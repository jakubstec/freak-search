/**
 * Deterministic fake contact corpus for PoC benchmarks.
 * Fields: id, name, email — same recipe as ROADMAP P1.
 */

import fs from 'node:fs'

const FIRST = [
  'John', 'Jane', 'Michael', 'Sarah', 'David', 'Emily', 'Robert', 'Lisa',
  'William', 'Mary', 'James', 'Patricia', 'Richard', 'Jennifer', 'Thomas', 'Linda',
  'Charles', 'Barbara', 'Joseph', 'Elizabeth', 'José', 'François', 'Müller', 'Łukasz',
]

const LAST = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
  'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas',
  'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Perez', 'Thompson', 'White',
]

export function mulberry32(seed) {
  return function () {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function generateContacts(count, seed = 42) {
  const rand = mulberry32(seed)
  const contacts = []
  for (let i = 0; i < count; i++) {
    const first = FIRST[Math.floor(rand() * FIRST.length)]
    const last = LAST[Math.floor(rand() * LAST.length)]
    const name = `${first} ${last}`
    const slug = `${first}.${last}`.toLowerCase().replace(/[^a-z0-9.]/g, '')
    const email = `${slug}${i}@example.com`
    contacts.push({ id: String(i + 1), name, email })
  }
  return contacts
}

export const QUERIES = [
  { key: 'exact', query: 'John Smith', mode: 'exact' },
  { key: 'typo', query: 'jhon', mode: 'fuzzy' },
  { key: 'prefix', query: 'joh', mode: 'prefix' },
  { key: 'two_word', query: 'john sm', mode: 'fuzzy' },
  { key: 'miss', query: 'zzzznotfound', mode: 'miss' },
]

export function writeCorpusJson(path, contacts) {
  fs.writeFileSync(path, JSON.stringify(contacts))
}
