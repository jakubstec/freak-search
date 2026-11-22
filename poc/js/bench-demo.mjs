/**
 * PoC benchmark demo — JS baselines + C++ columns for RESULTS.md shape.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fuse from 'fuse.js'
import { generateContacts, QUERIES, writeCorpusJson } from './corpus.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data')
const BENCH = path.join(ROOT, 'build', 'poc_bench')

const SIZES = [1000, 10000, 40000, 100000]
const ITERATIONS = 30
const FUSE_OPTIONS = {
  keys: [{ name: 'name', weight: 1 }, { name: 'email', weight: 0.5 }],
  threshold: 0.6,
  ignoreLocation: true,
  ignoreDiacritics: true,
  includeMatches: false,
  includeScore: true,
}

function percentile(samples, p) {
  const s = [...samples].sort((a, b) => a - b)
  const rank = p * (s.length - 1)
  const lo = Math.floor(rank)
  const hi = Math.ceil(rank)
  if (lo === hi) return s[lo]
  return s[lo] + (s[hi] - s[lo]) * (rank - lo)
}

function bench(fn, n = ITERATIONS) {
  const samples = []
  for (let i = 0; i < n; i++) {
    const t0 = performance.now()
    fn()
    samples.push(performance.now() - t0)
  }
  return { p50: percentile(samples, 0.5), p95: percentile(samples, 0.95) }
}

function runCpp(corpus, query, mode, threads) {
  const result = spawnSync(
    BENCH,
    [
      '--corpus',
      corpus,
      '--query',
      query,
      '--mode',
      mode,
      '--threads',
      String(threads),
      '--iterations',
      String(ITERATIONS),
    ],
    { encoding: 'utf8' },
  )
  const out = (result.stdout || '') + (result.stderr || '')
  if (result.status !== 0) {
    throw new Error(out || 'poc_bench failed')
  }
  const p50 = out.match(/p50_ms=([0-9.]+)/)
  const p95 = out.match(/p95_ms=([0-9.]+)/)
  return {
    p50: p50 ? parseFloat(p50[1]) : 0,
    p95: p95 ? parseFloat(p95[1]) : 0,
  }
}

fs.mkdirSync(DATA_DIR, { recursive: true })
console.log(`host=${process.platform} ${process.arch} node=${process.version}`)
console.log(`fuse.js=7.5.0 clang=-O3 iterations=${ITERATIONS}`)
console.log('')

for (const n of SIZES) {
  const corpus = path.join(DATA_DIR, `contacts-${n}.json`)
  if (!fs.existsSync(corpus)) {
    writeCorpusJson(corpus, generateContacts(n))
  }
  const contacts = JSON.parse(fs.readFileSync(corpus, 'utf8'))
  const fuse = new Fuse(contacts, FUSE_OPTIONS)
  console.log(`### corpus ${n}`)
  for (const { key, query } of QUERIES) {
    const includes = bench(() =>
      contacts.filter((c) => {
        const q = query.toLowerCase()
        const name = c.name.toLowerCase()
        const email = c.email.toLowerCase()
        return name.includes(q) || email.includes(q)
      }),
    )
    const fuseMs = bench(() => fuse.search(query))
    const cppMode = key === 'prefix' || key === 'exact' ? 'exact' : 'bitap'
    const cpp1 = runCpp(corpus, query, cppMode, 1)
    const cpp4 =
      n >= 40000 && cppMode === 'bitap' && key !== 'miss'
        ? runCpp(corpus, query, cppMode, 4)
        : null
    console.log(
      [
        `query=${key}`,
        `includes_p50=${includes.p50.toFixed(2)}`,
        `fuse_p50=${fuseMs.p50.toFixed(2)}`,
        `cpp1_p50=${cpp1.p50.toFixed(2)}`,
        cpp4 ? `cpp4_p50=${cpp4.p50.toFixed(2)}` : null,
      ]
        .filter(Boolean)
        .join(' '),
    )
  }
  console.log('')
}
