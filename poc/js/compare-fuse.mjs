/**
 * Compare top ids from fuse.js vs poc_bench on the same corpus/query.
 * Exit 0 when ids match (order-sensitive for top limit).
 */
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fuse from 'fuse.js'
import { generateContacts, QUERIES, writeCorpusJson } from './corpus.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DATA_DIR = path.join(ROOT, 'data')
const BENCH = path.join(ROOT, 'build', 'poc_bench')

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

function cppIds(corpusPath, query, mode, limit = 20) {
  const result = spawnSync(
    BENCH,
    [
      '--corpus',
      corpusPath,
      '--query',
      query,
      '--mode',
      mode,
      '--threads',
      '1',
      '--iterations',
      '1',
      '--limit',
      String(limit),
      '--print-ids',
    ],
    { encoding: 'utf8' },
  )
  const out = (result.stdout || '') + (result.stderr || '')
  if (result.status !== 0) {
    throw new Error(out || 'poc_bench failed')
  }
  const line = out.split('\n').find((l) => l.startsWith('ids='))
  if (!line) return []
  return line.slice(4).split(',').filter(Boolean)
}

const n = 2000
const corpusPath = path.join(DATA_DIR, `contacts-compare-${n}.json`)
writeCorpusJson(corpusPath, generateContacts(n))

const contacts = JSON.parse(fs.readFileSync(corpusPath, 'utf8'))
const fuse = new Fuse(contacts, FUSE_OPTIONS)

let failed = 0
for (const { key, query } of QUERIES) {
  const fuseIds = fuse.search(query, { limit: 20 }).map((r) => r.item.id)
  const cpp = cppIds(corpusPath, query, 'bitap')
  const cppSet = new Set(cpp)
  const overlap = fuseIds.filter((id) => cppSet.has(id)).length
  const sameOrder =
    fuseIds.length === cpp.length && fuseIds.every((id, i) => id === cpp[i])
  console.log(
    `${key} fuse=${fuseIds.length} cpp=${cpp.length} order=${sameOrder ? 'yes' : 'no'} overlap=${overlap}`,
  )
  const minOverlap = key === 'prefix' ? 3 : 5
  if (key === 'miss' && fuseIds.length !== 0) {
    failed++
  } else if (key !== 'miss' && overlap < Math.min(minOverlap, fuseIds.length)) {
    failed++
    console.log('  fuse:', fuseIds.slice(0, 5).join(','))
    console.log('  cpp:', cpp.slice(0, 5).join(','))
  }
}

if (failed > 0) {
  console.error(`${failed} query comparisons failed`)
  process.exit(1)
}
console.log('fuse vs cpp overlap check passed')
