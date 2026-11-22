import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Keyboard,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'

import { createFrqIndex, createSearchRuntime, searchOnRuntime } from 'react-native-frq-search'

import { fmtMs } from './bench'
import {
  CORPUS_SIZES,
  EXACT_QUERIES,
  FUZZY_QUERIES,
  generateContacts,
  type Contact,
  type CorpusSize,
  type DemoQuery,
} from './corpus'
import {
  benchFuse,
  benchIncludes,
  benchNative,
  RESULT_LIMIT,
  THRESHOLD,
  type EngineId,
  type EngineResult,
} from './engines'
import {
  benchFuseBurst,
  benchIncludesBurst,
  benchNativeSyncBurst,
  benchNativeWorkletBurst,
  formatOccupancyReport,
  type OccupancyResult,
} from './occupancy'

type TrackId = 'fuzzy' | 'exact'

const ENGINE_LABEL: Record<EngineId, string> = {
  native: 'Native (C++)',
  fuse: 'fuse.js',
  includes: 'JS includes',
}

const ENGINE_HINT: Record<EngineId, string> = {
  native: 'HybridObject · C++ threads',
  fuse: 'Hermes · JS thread · Bitap',
  includes: 'filter+includes · JS thread',
}

const THREAD_OPTIONS = [1, 2, 4] as const
const ITERATIONS_SINGLE = 20
const ITERATIONS_ALL = 12
const ITERATIONS_OCCUPANCY = 20
const LIVE_PREVIEW = 8
const OCCUPANCY_QUERY = 'jhon'

type EnabledEngines = Record<EngineId, boolean>

type QueryRow = DemoQuery & {
  results: EngineResult[]
}

type BenchReport = {
  track: TrackId
  corpusSize: number
  threads: number
  ingestMs: number | null
  blobBytes: number | null
  iterations: number
  engines: EngineId[]
  rows: QueryRow[]
}

const TRACK_DEFAULT_ENGINES: Record<TrackId, EnabledEngines> = {
  fuzzy: { native: true, fuse: true, includes: false },
  exact: { native: true, fuse: false, includes: true },
}

const TRACK_DEFAULT_QUERY: Record<TrackId, string> = {
  fuzzy: 'typo',
  exact: 'exact',
}

function queriesForTrack(track: TrackId): DemoQuery[] {
  return track === 'fuzzy' ? FUZZY_QUERIES : EXACT_QUERIES
}

function enginesForTrack(track: TrackId, enabled: EnabledEngines): EngineId[] {
  const allowed =
    track === 'fuzzy' ? (['native', 'fuse'] as EngineId[]) : (['native', 'includes'] as EngineId[])
  return allowed.filter((id) => enabled[id])
}

function canCompareEngines(track: TrackId, a: EngineId, b: EngineId): boolean {
  if (track === 'fuzzy') {
    return (a === 'native' && b === 'fuse') || (a === 'fuse' && b === 'native')
  }
  return (a === 'native' && b === 'includes') || (a === 'includes' && b === 'native')
}

function pad(s: string, n: number): string {
  return s.length >= n ? s : s + ' '.repeat(n - s.length)
}

function formatHits(res: EngineResult): string {
  if (res.matchedTotal != null && res.matchedTotal > res.hits) {
    return `${res.hits} returned (matched ${res.matchedTotal})`
  }
  return `${res.hits} returned`
}

function formatReport(r: BenchReport): string {
  const lines: string[] = []
  lines.push(
    `track=${r.track} · limit=${RESULT_LIMIT} · threshold=${THRESHOLD} · corpus ${r.corpusSize.toLocaleString()} · ${r.iterations}× · ${r.threads} thread${r.threads === 1 ? '' : 's'} · ${r.engines.join(', ')}`
  )
  if (r.ingestMs != null && r.blobBytes != null) {
    lines.push(`Ingest native: ${fmtMs(r.ingestMs)} ms · blob ${r.blobBytes.toLocaleString()} B`)
  }
  lines.push('')

  for (const row of r.rows) {
    lines.push(`▸ ${row.label}  "${row.query}"  (${row.note})`)
    const native = row.results.find((x) => x.engine === 'native')
    for (const res of row.results) {
      const tag = pad(ENGINE_LABEL[res.engine], 14)
      lines.push(
        `    ${tag}  p50 ${pad(fmtMs(res.timing.p50) + ' ms', 8)}  p95 ${pad(fmtMs(res.timing.p95) + ' ms', 8)}  ${formatHits(res)}`
      )
    }
    if (native && native.timing.p50 > 0) {
      for (const other of row.results.filter(
        (x) =>
          x.engine !== 'native' &&
          x.timing.p50 > 0 &&
          canCompareEngines(r.track, native.engine, x.engine)
      )) {
        const speedup = other.timing.p50 / native.timing.p50
        lines.push(`    → ${other.engine}/native p50: ${speedup.toFixed(1)}×`)
      }
    }
    lines.push('')
  }

  return lines.join('\n').trimEnd()
}

function Chip({
  label,
  selected,
  disabled,
  onPress,
}: {
  label: string
  selected: boolean
  disabled?: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={8}
      style={[styles.chip, selected && styles.chipSelected, disabled && styles.disabled]}
    >
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  )
}

function ResultCard({ row, track }: { row: QueryRow; track: TrackId }) {
  const native = row.results.find((r) => r.engine === 'native')
  const comparables =
    native && native.timing.p50 > 0
      ? row.results.filter(
          (r) =>
            r.engine !== 'native' &&
            r.timing.p50 > 0 &&
            canCompareEngines(track, native.engine, r.engine)
        )
      : []

  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>
        {row.label} · “{row.query}”
      </Text>
      <Text style={styles.cardNote}>{row.note}</Text>

      {row.results.map((res) => (
        <View key={res.engine} style={styles.engineRow}>
          <View style={styles.engineMeta}>
            <Text style={styles.engineName}>{ENGINE_LABEL[res.engine]}</Text>
            <Text style={styles.engineHint}>{ENGINE_HINT[res.engine]}</Text>
          </View>
          <View style={styles.engineNums}>
            <Text style={styles.numLine}>
              p50 <Text style={styles.numValue}>{fmtMs(res.timing.p50)}</Text> ms
            </Text>
            <Text style={styles.numLine}>
              p95 <Text style={styles.numValue}>{fmtMs(res.timing.p95)}</Text> ms
            </Text>
            <Text style={styles.hitsLine}>{formatHits(res)}</Text>
          </View>
        </View>
      ))}

      {comparables.map((other) => (
        <Text key={other.engine} style={styles.speedup}>
          {ENGINE_LABEL[other.engine]} vs native (p50):{' '}
          {(other.timing.p50 / native!.timing.p50).toFixed(1)}× slower
        </Text>
      ))}
    </View>
  )
}

function OccupancyCard({ result }: { result: OccupancyResult }) {
  return (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{result.label}</Text>
      <Text style={styles.cardNote}>{result.hint}</Text>
      <View style={styles.engineRow}>
        <View style={styles.engineMeta}>
          <Text style={styles.engineName}>JS thread blocked</Text>
        </View>
        <View style={styles.engineNums}>
          <Text style={styles.numLine}>
            p50 <Text style={styles.numValue}>{fmtMs(result.jsBlocked.p50)}</Text> ms
          </Text>
          <Text style={styles.numLine}>
            p95 <Text style={styles.numValue}>{fmtMs(result.jsBlocked.p95)}</Text> ms
          </Text>
        </View>
      </View>
      <View style={styles.engineRow}>
        <View style={styles.engineMeta}>
          <Text style={styles.engineName}>Wall clock to result</Text>
        </View>
        <View style={styles.engineNums}>
          <Text style={styles.numLine}>
            p50 <Text style={styles.numValue}>{fmtMs(result.wallClock.p50)}</Text> ms
          </Text>
          <Text style={styles.numLine}>
            p95 <Text style={styles.numValue}>{fmtMs(result.wallClock.p95)}</Text> ms
          </Text>
          <Text style={styles.hitsLine}>{result.hits} returned</Text>
        </View>
      </View>
    </View>
  )
}

export default function App() {
  const index = useMemo(() => createFrqIndex(), [])
  const searchRuntime = useMemo(() => createSearchRuntime(), [])
  const corpusCache = useRef(new Map<number, Contact[]>())
  const contactById = useRef(new Map<string, Contact>())

  const [track, setTrack] = useState<TrackId>('fuzzy')
  const [size, setSize] = useState<CorpusSize>(40000)
  const [threads, setThreads] = useState(1)
  const [enabled, setEnabled] = useState<EnabledEngines>(TRACK_DEFAULT_ENGINES.fuzzy)
  const [queryKey, setQueryKey] = useState(TRACK_DEFAULT_QUERY.fuzzy)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState('')
  const [report, setReport] = useState<BenchReport | null>(null)
  const [occupancy, setOccupancy] = useState<OccupancyResult[] | null>(null)
  const [log, setLog] = useState('Pick a track and run a benchmark.')

  const [liveQuery, setLiveQuery] = useState('jhon')
  const [liveNames, setLiveNames] = useState<string[]>([])
  const [liveMs, setLiveMs] = useState<number | null>(null)
  const [indexReady, setIndexReady] = useState(false)

  const trackQueries = queriesForTrack(track)
  const selectedQuery = trackQueries.find((q) => q.key === queryKey) ?? trackQueries[0]
  const selectedEngines = enginesForTrack(track, enabled)
  const selectedCount = selectedEngines.length

  const contactsFor = useCallback((n: number): Contact[] => {
    let list = corpusCache.current.get(n)
    if (!list) {
      list = generateContacts(n)
      corpusCache.current.set(n, list)
    }
    contactById.current = new Map(list.map((c) => [c.id, c]))
    return list
  }, [])

  const ingestCorpus = useCallback(
    (n: number, thr: number) => {
      const contacts = contactsFor(n)
      index.setThreadCount(thr)
      const ms = index.setDocuments(contacts)
      setIndexReady(true)
      return { contacts, ingestMs: ms, blobBytes: index.byteSize() }
    },
    [contactsFor, index]
  )

  useEffect(() => {
    ingestCorpus(size, threads)
  }, [size, threads, ingestCorpus])

  useEffect(() => {
    let cancelled = false
    const handle = setTimeout(() => {
      if (!indexReady) return
      const q = liveQuery.trim()
      if (!q) {
        setLiveNames([])
        setLiveMs(null)
        return
      }
      const wallT0 = global.performance.now()
      searchOnRuntime(searchRuntime, index, q, 'bitap', THRESHOLD, RESULT_LIMIT)
        .then((r) => {
          if (cancelled) return
          setLiveMs(global.performance.now() - wallT0)
          setLiveNames(
            r.ids
              .slice(0, LIVE_PREVIEW)
              .map((id) => contactById.current.get(id)?.name ?? `#${id}`)
          )
        })
        .catch((e) => {
          if (cancelled) return
          setLiveMs(null)
          setLiveNames([])
          setLog(`Live search error: ${e instanceof Error ? e.message : String(e)}`)
        })
    }, 50)
    return () => {
      cancelled = true
      clearTimeout(handle)
    }
  }, [liveQuery, index, indexReady, searchRuntime])

  const switchTrack = (next: TrackId) => {
    if (next === track || busy) return
    setTrack(next)
    setEnabled({ ...TRACK_DEFAULT_ENGINES[next] })
    setQueryKey(TRACK_DEFAULT_QUERY[next])
    setReport(null)
  }

  const toggleEngine = (id: EngineId) => {
    setEnabled((prev) => {
      const next = { ...prev, [id]: !prev[id] }
      if (!enginesForTrack(track, next).length) return prev
      return next
    })
  }

  const runQueries = async (queries: DemoQuery[], iterations: number) => {
    Keyboard.dismiss()

    if (selectedCount === 0) {
      setLog('Select at least one engine for this track.')
      return
    }

    setBusy(true)
    setReport(null)
    setOccupancy(null)
    setProgress(`Preparing ${size.toLocaleString()} contacts…`)
    setLog(`Benchmarking ${track} track @ ${size.toLocaleString()}…`)

    await new Promise<void>((r) => setTimeout(r, 50))

    try {
      let ingestMs: number | null = null
      let blobBytes: number | null = null

      if (enabled.native) {
        const ingested = ingestCorpus(size, threads)
        ingestMs = ingested.ingestMs
        blobBytes = ingested.blobBytes
      }

      const contacts = contactsFor(size)
      const rows: QueryRow[] = []

      for (const q of queries) {
        const results: EngineResult[] = []

        if (enabled.native) {
          setProgress(`Native · “${q.query}”`)
          const mode = track === 'fuzzy' ? 'bitap' : 'exact'
          results.push(
            await benchNative(index, q.query, mode, iterations, {
              threshold: THRESHOLD,
              limit: RESULT_LIMIT,
            })
          )
        }
        if (track === 'fuzzy' && enabled.fuse) {
          setProgress(`fuse.js · “${q.query}”`)
          results.push(await benchFuse(contacts, q.query, iterations, RESULT_LIMIT))
        }
        if (track === 'exact' && enabled.includes) {
          setProgress(`includes · “${q.query}”`)
          results.push(await benchIncludes(contacts, q.query, iterations, RESULT_LIMIT))
        }

        rows.push({ ...q, results })
      }

      const result: BenchReport = {
        track,
        corpusSize: size,
        threads,
        ingestMs,
        blobBytes,
        iterations,
        engines: selectedEngines,
        rows,
      }
      setReport(result)
      setLog(formatReport(result))
    } catch (e) {
      setLog(`Error: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const runSingle = () => runQueries([selectedQuery], ITERATIONS_SINGLE)
  const runAllInTrack = () => runQueries(trackQueries, ITERATIONS_ALL)

  const runOccupancyBurst = async () => {
    Keyboard.dismiss()
    setBusy(true)
    setReport(null)
    setOccupancy(null)
    setProgress(`JS thread burst · “${OCCUPANCY_QUERY}” @ ${size.toLocaleString()}…`)
    setLog(`Occupancy burst @ ${size.toLocaleString()}…`)

    await new Promise<void>((r) => setTimeout(r, 50))

    try {
      ingestCorpus(size, threads)
      const contacts = contactsFor(size)
      const results: OccupancyResult[] = []

      setProgress('Native sync burst…')
      results.push(
        benchNativeSyncBurst(index, OCCUPANCY_QUERY, 'bitap', ITERATIONS_OCCUPANCY)
      )

      setProgress('Native worklet burst…')
      results.push(
        await benchNativeWorkletBurst(
          searchRuntime,
          index,
          OCCUPANCY_QUERY,
          'bitap',
          ITERATIONS_OCCUPANCY
        )
      )

      setProgress('fuse.js burst…')
      results.push(benchFuseBurst(contacts, OCCUPANCY_QUERY, ITERATIONS_OCCUPANCY))

      setProgress('includes burst…')
      results.push(benchIncludesBurst(contacts, OCCUPANCY_QUERY, ITERATIONS_OCCUPANCY))

      setOccupancy(results)
      setLog(formatOccupancyReport(OCCUPANCY_QUERY, size, ITERATIONS_OCCUPANCY, results))
    } catch (e) {
      setLog(`Error: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setBusy(false)
      setProgress('')
    }
  }

  const trackCaption =
    track === 'fuzzy'
      ? 'Typo-tolerant Bitap. C++ thread pool in native; worklet path keeps JS thread idle. Threshold 0.6 = fuse default.'
      : 'Substring match. Compare native blob scan vs filter+includes — both return top 20.'

  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
      >
        <Text style={styles.title}>freak-search</Text>
        <Text style={styles.subtitle}>
          Same {size >= 1000 ? `${size / 1000}k` : size} contacts · top {RESULT_LIMIT} · fuse
          threshold {THRESHOLD}
        </Text>

        <Text style={styles.section}>Track</Text>
        <View style={styles.chipRow}>
          <Chip
            label="Fuzzy typeahead"
            selected={track === 'fuzzy'}
            disabled={busy}
            onPress={() => switchTrack('fuzzy')}
          />
          <Chip
            label="Exact substring"
            selected={track === 'exact'}
            disabled={busy}
            onPress={() => switchTrack('exact')}
          />
        </View>
        <Text style={styles.caption}>{trackCaption}</Text>

        <Text style={styles.section}>Engines</Text>
        <View style={styles.chipRow}>
          {(track === 'fuzzy' ? (['native', 'fuse'] as EngineId[]) : (['native', 'includes'] as EngineId[])).map(
            (id) => (
              <Chip
                key={id}
                label={ENGINE_LABEL[id]}
                selected={enabled[id]}
                disabled={busy}
                onPress={() => toggleEngine(id)}
              />
            )
          )}
        </View>
        {track === 'fuzzy' && (
          <Text style={styles.caption}>
            includes is not in this track — it cannot find typos like “jhon”.
          </Text>
        )}

        <Text style={styles.section}>Corpus size</Text>
        <View style={styles.chipRow}>
          {CORPUS_SIZES.map((n) => (
            <Chip
              key={n}
              label={n >= 1000 ? `${n / 1000}k` : String(n)}
              selected={size === n}
              disabled={busy}
              onPress={() => setSize(n)}
            />
          ))}
        </View>

        <Text style={styles.section}>C++ threads (native only)</Text>
        <View style={styles.chipRow}>
          {THREAD_OPTIONS.map((n) => (
            <Chip
              key={n}
              label={String(n)}
              selected={threads === n}
              disabled={busy}
              onPress={() => setThreads(n)}
            />
          ))}
        </View>

        <Text style={styles.section}>Query</Text>
        <View style={styles.chipRow}>
          {trackQueries.map((q) => (
            <Chip
              key={q.key}
              label={q.query}
              selected={queryKey === q.key}
              disabled={busy}
              onPress={() => setQueryKey(q.key)}
            />
          ))}
        </View>
        <Text style={styles.caption}>
          {selectedQuery.label} — {selectedQuery.note}
        </Text>

        <View style={styles.btnRow}>
          <Pressable
            style={[styles.btn, styles.btnPrimary, (busy || selectedCount === 0) && styles.disabled]}
            onPress={runSingle}
            disabled={busy || selectedCount === 0}
            hitSlop={4}
          >
            <Text style={styles.btnPrimaryText}>Run 20×</Text>
            <Text style={styles.btnSubLight}>
              “{selectedQuery.query}” · {selectedCount} engine{selectedCount === 1 ? '' : 's'}
            </Text>
          </Pressable>
          <Pressable
            style={[styles.btn, (busy || selectedCount === 0) && styles.disabled]}
            onPress={runAllInTrack}
            disabled={busy || selectedCount === 0}
            hitSlop={4}
          >
            <Text style={styles.btnText}>Run all in track</Text>
            <Text style={styles.btnSub}>
              {trackQueries.length} quer{trackQueries.length === 1 ? 'y' : 'ies'} · 12× each
            </Text>
          </Pressable>
        </View>

        <Pressable
          style={[styles.btn, styles.btnOccupancy, busy && styles.disabled]}
          onPress={runOccupancyBurst}
          disabled={busy}
          hitSlop={4}
        >
          <Text style={styles.btnText}>JS thread burst</Text>
          <Text style={styles.btnSub}>
            20× “{OCCUPANCY_QUERY}” · sync / worklet / fuse / includes
          </Text>
        </Pressable>
        <Text style={styles.caption}>
          Measures JS thread time blocked vs wall-clock to result. C++ thread pool ≠ worker runtime.
        </Text>

        {busy && (
          <View style={styles.loading}>
            <ActivityIndicator size="large" color="#2563eb" />
            <Text style={styles.loadingText}>{progress || 'Measuring…'}</Text>
          </View>
        )}

        <Text style={styles.section}>Live typeahead (worklet)</Text>
        <TextInput
          style={styles.searchInput}
          value={liveQuery}
          onChangeText={setLiveQuery}
          placeholder="Type to search…"
          placeholderTextColor="#94a3b8"
          autoCapitalize="none"
          autoCorrect={false}
          editable={!busy}
        />
        <Text style={styles.caption}>
          searchOnRuntime — UI thread enqueues; C++ runs on worker + native pool. Wall clock shown
          below.
        </Text>
        {liveMs != null && liveQuery.trim() !== '' && (
          <Text style={styles.liveMeta}>
            Last search: <Text style={styles.bold}>{fmtMs(liveMs)} ms</Text>
            {liveNames.length > 0 ? ` · ${liveNames.length} shown` : ' · no hits'}
          </Text>
        )}
        {liveNames.length > 0 && (
          <View style={styles.liveList}>
            {liveNames.map((name, i) => (
              <Text key={`${i}-${name}`} style={styles.liveItem}>
                {name}
              </Text>
            ))}
          </View>
        )}

        {report && !busy && report.ingestMs != null && report.blobBytes != null && (
          <View style={styles.summary}>
            <Text style={styles.summaryLine}>
              Ingest: <Text style={styles.bold}>{fmtMs(report.ingestMs)} ms</Text>
              {' · '}
              blob {report.blobBytes.toLocaleString()} B
            </Text>
          </View>
        )}

        {occupancy?.map((row) => (
          <OccupancyCard key={row.path} result={row} />
        ))}

        {report?.rows.map((row) => (
          <ResultCard key={row.key} row={row} track={report.track} />
        ))}

        <Text style={styles.section}>Log</Text>
        <Text style={styles.log} selectable>
          {log}
        </Text>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f8fafc' },
  scroll: { padding: 20, paddingBottom: 48 },
  title: {
    fontSize: 28,
    fontWeight: '800',
    color: '#0f172a',
    letterSpacing: -0.6,
  },
  subtitle: { fontSize: 15, color: '#64748b', marginTop: 4, marginBottom: 8 },
  section: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
    marginTop: 20,
    marginBottom: 10,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  caption: { fontSize: 12, color: '#94a3b8', marginTop: 8, lineHeight: 17 },
  chip: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  chipSelected: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  chipText: { fontSize: 15, fontWeight: '600', color: '#334155' },
  chipTextSelected: { color: '#fff' },
  btnRow: { gap: 10, marginTop: 20 },
  btn: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 14,
    padding: 16,
  },
  btnPrimary: { backgroundColor: '#2563eb', borderColor: '#2563eb' },
  btnOccupancy: { marginTop: 10 },
  disabled: { opacity: 0.5 },
  btnText: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  btnPrimaryText: { fontSize: 16, fontWeight: '700', color: '#fff' },
  btnSub: { fontSize: 13, color: '#64748b', marginTop: 2 },
  btnSubLight: { fontSize: 13, color: '#bfdbfe', marginTop: 2 },
  loading: { alignItems: 'center', marginTop: 24, gap: 10 },
  loadingText: { fontSize: 14, color: '#64748b', textAlign: 'center' },
  searchInput: {
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 17,
    backgroundColor: '#fff',
    color: '#0f172a',
  },
  liveMeta: { fontSize: 13, color: '#475569', marginTop: 8 },
  liveList: {
    marginTop: 8,
    backgroundColor: '#fff',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
  },
  liveItem: {
    fontSize: 15,
    color: '#1e293b',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#e2e8f0',
  },
  summary: {
    marginTop: 16,
    padding: 12,
    backgroundColor: '#eff6ff',
    borderRadius: 12,
  },
  summaryLine: { fontSize: 14, color: '#1e3a8a' },
  bold: { fontWeight: '700' },
  card: {
    marginTop: 12,
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  cardTitle: { fontSize: 16, fontWeight: '700', color: '#0f172a' },
  cardNote: { fontSize: 12, color: '#94a3b8', marginTop: 2, marginBottom: 10 },
  engineRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
  },
  engineMeta: { flex: 1 },
  engineName: { fontSize: 14, fontWeight: '600', color: '#1e293b' },
  engineHint: { fontSize: 11, color: '#94a3b8', marginTop: 1 },
  engineNums: { alignItems: 'flex-end' },
  numLine: { fontSize: 13, color: '#475569' },
  numValue: { fontWeight: '700', color: '#0f172a', fontVariant: ['tabular-nums'] },
  hitsLine: { fontSize: 12, color: '#64748b', marginTop: 2, textAlign: 'right' },
  speedup: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '600',
    color: '#047857',
  },
  log: {
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontSize: 11,
    lineHeight: 16,
    color: '#334155',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
})
