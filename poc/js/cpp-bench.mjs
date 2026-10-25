import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execSync } from 'node:child_process'
import {
  generateContacts,
  QUERIES,
  writeCorpusJson,
} from './corpus.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data')
const BUILD_DIR = path.join(ROOT, 'build')
const BENCH = path.join(BUILD_DIR, 'poc_bench')

const SIZES = [1000, 10000, 40000, 100000]
const THREADS = [1, 2, 4, 8]
const ITERATIONS = 50

function ensureCorpus() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  for (const n of SIZES) {
    const file = path.join(DATA_DIR, `contacts-${n}.json`)
    if (!fs.existsSync(file)) {
      writeCorpusJson(file, generateContacts(n))
    }
  }
}

function runCpp(queryKey, n, threads, mode) {
  const q = QUERIES.find((x) => x.key === queryKey)
  const corpus = path.join(DATA_DIR, `contacts-${n}.json`)
  const cmd = [
    BENCH,
    '--corpus',
    corpus,
    '--query',
    q.query,
    '--mode',
    mode,
    '--threads',
    String(threads),
    '--iterations',
    String(ITERATIONS),
  ]
  const out = execSync(cmd.join(' '), { encoding: 'utf8' })
  const p50 = out.match(/p50_ms=([0-9.]+)/)
  const p95 = out.match(/p95_ms=([0-9.]+)/)
  const ingest = out.match(/ingest_ms=([0-9.]+)/)
  return {
    p50: p50 ? parseFloat(p50[1]) : 0,
    p95: p95 ? parseFloat(p95[1]) : 0,
    ingest: ingest ? parseFloat(ingest[1]) : 0,
  }
}

ensureCorpus()

if (!fs.existsSync(BENCH)) {
  console.error(`missing ${BENCH} — build poc_bench first`)
  process.exit(1)
}

console.log('cpp_bench host=' + process.platform + ' ' + process.arch)
for (const n of [40000, 100000]) {
  console.log(`## corpus=${n}`)
  for (const q of QUERIES) {
    const mode = q.mode === 'prefix' || q.mode === 'exact' ? 'exact' : 'bitap'
    for (const t of THREADS) {
      const r = runCpp(q.key, n, t, mode)
      console.log(
        `query=${q.key} threads=${t} mode=${mode} p50=${r.p50.toFixed(3)} p95=${r.p95.toFixed(3)} ingest=${r.ingest.toFixed(3)}`,
      )
    }
  }
}
