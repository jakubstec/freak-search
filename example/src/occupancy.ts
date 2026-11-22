import Fuse from 'fuse.js'
import {
  searchOnRuntime,
  type FrqIndex,
  type SearchMode,
} from 'react-native-frq-search'
import type { WorkletRuntime } from 'react-native-worklets'

import { toTiming, type Timing } from './bench'
import type { Contact } from './corpus'
import { FUSE_OPTIONS, RESULT_LIMIT, searchIncludes, THRESHOLD } from './engines'

export type OccupancyPath = 'native-sync' | 'native-worklet' | 'fuse' | 'includes'

export type OccupancyResult = {
  path: OccupancyPath
  label: string
  hint: string
  hits: number
  jsBlocked: Timing
  wallClock: Timing
}

const PATH_LABEL: Record<OccupancyPath, { label: string; hint: string }> = {
  'native-sync': {
    label: 'Native sync',
    hint: 'HybridObject on JS thread — blocks until C++ returns',
  },
  'native-worklet': {
    label: 'Native worklet',
    hint: 'Worker runtime — JS thread only enqueues',
  },
  fuse: {
    label: 'fuse.js',
    hint: 'Bitap on JS thread',
  },
  includes: {
    label: 'JS includes',
    hint: 'filter+includes on JS thread',
  },
}

function sample(iterations: number, run: () => void): number[] {
  const samples: number[] = []
  for (let i = 0; i < iterations; i++) {
    const t0 = global.performance.now()
    run()
    samples.push(global.performance.now() - t0)
  }
  samples.sort((a, b) => a - b)
  return samples
}

export function benchNativeSyncBurst(
  index: FrqIndex,
  query: string,
  mode: SearchMode,
  iterations: number,
  threshold: number = THRESHOLD,
  limit: number = RESULT_LIMIT
): OccupancyResult {
  let hits = 0
  const samples = sample(iterations, () => {
    const r = index.search(query, mode, threshold, limit)
    hits = r.ids.length
  })
  const timing = toTiming(samples)
  return {
    path: 'native-sync',
    ...PATH_LABEL['native-sync'],
    hits,
    jsBlocked: timing,
    wallClock: timing,
  }
}

export async function benchNativeWorkletBurst(
  runtime: WorkletRuntime,
  index: FrqIndex,
  query: string,
  mode: SearchMode,
  iterations: number,
  threshold: number = THRESHOLD,
  limit: number = RESULT_LIMIT
): Promise<OccupancyResult> {
  let hits = 0
  const blockedSamples: number[] = []
  const wallSamples: number[] = []

  for (let i = 0; i < iterations; i++) {
    const wallT0 = global.performance.now()
    const blockedT0 = global.performance.now()
    const promise = searchOnRuntime(runtime, index, query, mode, threshold, limit)
    const blockedT1 = global.performance.now()
    const result = await promise
    const wallT1 = global.performance.now()
    blockedSamples.push(blockedT1 - blockedT0)
    wallSamples.push(wallT1 - wallT0)
    hits = result.ids.length
  }

  blockedSamples.sort((a, b) => a - b)
  wallSamples.sort((a, b) => a - b)
  return {
    path: 'native-worklet',
    ...PATH_LABEL['native-worklet'],
    hits,
    jsBlocked: toTiming(blockedSamples),
    wallClock: toTiming(wallSamples),
  }
}

export function benchFuseBurst(
  contacts: Contact[],
  query: string,
  iterations: number,
  limit: number = RESULT_LIMIT
): OccupancyResult {
  const fuse = new Fuse(contacts, FUSE_OPTIONS)
  let hits = 0
  const samples = sample(iterations, () => {
    hits = fuse.search(query, { limit }).length
  })
  const timing = toTiming(samples)
  return {
    path: 'fuse',
    ...PATH_LABEL.fuse,
    hits,
    jsBlocked: timing,
    wallClock: timing,
  }
}

export function benchIncludesBurst(
  contacts: Contact[],
  query: string,
  iterations: number,
  limit: number = RESULT_LIMIT
): OccupancyResult {
  let hits = 0
  const samples = sample(iterations, () => {
    const all = searchIncludes(contacts, query)
    hits = Math.min(all.length, limit)
  })
  const timing = toTiming(samples)
  return {
    path: 'includes',
    ...PATH_LABEL.includes,
    hits,
    jsBlocked: timing,
    wallClock: timing,
  }
}

export function formatOccupancyReport(
  query: string,
  corpusSize: number,
  iterations: number,
  results: OccupancyResult[]
): string {
  const lines: string[] = []
  lines.push(
    `occupancy burst · query "${query}" · corpus ${corpusSize.toLocaleString()} · ${iterations}× back-to-back (no yield)`
  )
  lines.push('')
  for (const r of results) {
    lines.push(`▸ ${r.label}  (${r.hint})`)
    lines.push(
      `    js blocked p50 ${r.jsBlocked.p50.toFixed(2)} ms · p95 ${r.jsBlocked.p95.toFixed(2)} ms`
    )
    lines.push(
      `    wall clock p50 ${r.wallClock.p50.toFixed(2)} ms · p95 ${r.wallClock.p95.toFixed(2)} ms · ${r.hits} returned`
    )
    lines.push('')
  }
  return lines.join('\n').trimEnd()
}
