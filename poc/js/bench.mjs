import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fuse from 'fuse.js'
import {
  generateContacts,
  QUERIES,
  writeCorpusJson,
} from './corpus.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data')

const SIZES = [1000, 10000, 40000, 100000]
const ITERATIONS = 50

const FUSE_OPTIONS = {
  keys: [
    { name: 'name', weight: 1 },
    { name: 'email', weight: 0.5 },
  ],
  threshold: 0.6,
  ignoreLocation: true,
  ignoreDiacritics: true,
  includeMatches: false,
  includeScore: true,
}

function percentile(samples, p) {
  const sorted = [...samples].sort((a, b) => a - b)
  const rank = p * (sorted.length - 1)
  const lo = Math.floor(rank)
  const hi = Math.ceil(rank)
  if (lo === hi) return sorted[lo]
  const frac = rank - lo
  return sorted[lo] + (sorted[hi] - sorted[lo]) * frac
}

function bench(fn, iterations = ITERATIONS) {
  const samples = []
  for (let i = 0; i < iterations; i++) {
    const start = performance.now()
    fn()
    samples.push(performance.now() - start)
  }
  return { p50: percentile(samples, 0.5), p95: percentile(samples, 0.95) }
}

function searchIncludes(contacts, query, mode) {
  const q = query.toLowerCase()
  return contacts.filter((c) => {
    const name = c.name.toLowerCase()
    const email = c.email.toLowerCase()
    if (mode === 'prefix') {
      return name.startsWith(q) || email.startsWith(q)
    }
    return name.includes(q) || email.includes(q)
  })
}

function ensureData() {
  fs.mkdirSync(DATA_DIR, { recursive: true })
  for (const n of SIZES) {
    const file = path.join(DATA_DIR, `contacts-${n}.json`)
    if (!fs.existsSync(file)) {
      writeCorpusJson(file, generateContacts(n))
    }
  }
}

function printHelp() {
  console.log(`frq-poc bench

Usage:
  node bench.mjs                 Run JS baseline benchmarks (P1)
  node bench.mjs --gen-only      Generate corpus files only
  node bench.mjs --help

Outputs timing to stdout. Update poc/RESULTS.md with the table.
`)
}

function runBenchmarks() {
  const host = `${process.platform} ${process.arch}`
  const node = process.version
  console.log(`host=${host} node=${node}`)
  console.log(`fuse.js=7.5.0 options=${JSON.stringify(FUSE_OPTIONS)}`)
  console.log(`iterations=${ITERATIONS}`)
  console.log('')

  for (const n of SIZES) {
    const file = path.join(DATA_DIR, `contacts-${n}.json`)
    const contacts = JSON.parse(fs.readFileSync(file, 'utf8'))
    const fuse = new Fuse(contacts, FUSE_OPTIONS)

    console.log(`## corpus=${n}`)
    for (const { key, query, mode } of QUERIES) {
      const includes = bench(() => searchIncludes(contacts, query, mode))
      const fuseMs =
        mode === 'miss' || mode === 'exact' || mode === 'prefix'
          ? bench(() => fuse.search(query))
          : bench(() => fuse.search(query))

      console.log(
        `query=${key} q="${query}" includes_p50=${includes.p50.toFixed(3)} includes_p95=${includes.p95.toFixed(3)} fuse_p50=${fuseMs.p50.toFixed(3)} fuse_p95=${fuseMs.p95.toFixed(3)}`,
      )
    }
    console.log('')
  }
}

const args = new Set(process.argv.slice(2))
if (args.has('--help') || args.has('-h')) {
  printHelp()
  process.exit(0)
}

ensureData()
if (args.has('--gen-only')) {
  console.log(`generated corpus in ${DATA_DIR}`)
  process.exit(0)
}

runBenchmarks()
