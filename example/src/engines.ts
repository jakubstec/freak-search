import Fuse from 'fuse.js'
import type { FrqIndex, SearchMode } from 'react-native-frq-search'

import { benchYielding } from './bench'
import type { Contact } from './corpus'

export const RESULT_LIMIT = 20
export const THRESHOLD = 0.6

export const FUSE_OPTIONS = {
  keys: [
    { name: 'name', weight: 1 },
    { name: 'email', weight: 0.5 },
  ],
  threshold: THRESHOLD,
  ignoreLocation: true,
  ignoreDiacritics: true,
  includeMatches: false,
  includeScore: true,
} as const

export type EngineId = 'native' | 'fuse' | 'includes'

export type EngineResult = {
  engine: EngineId
  /** Results returned to UI (capped at limit). */
  hits: number
  /** Total matches before limit — includes only. */
  matchedTotal?: number
  timing: { p50: number; p95: number }
}

export type BenchOptions = {
  threshold?: number
  limit?: number
}

export function searchIncludes(contacts: Contact[], query: string): Contact[] {
  const q = query.toLowerCase()
  return contacts.filter((c) => {
    const name = c.name.toLowerCase()
    const email = c.email.toLowerCase()
    return name.includes(q) || email.includes(q)
  })
}

export async function benchIncludes(
  contacts: Contact[],
  query: string,
  iterations: number,
  limit: number = RESULT_LIMIT
): Promise<EngineResult> {
  let hits = 0
  let matchedTotal = 0
  const timing = await benchYielding(() => {
    const all = searchIncludes(contacts, query)
    matchedTotal = all.length
    hits = Math.min(all.length, limit)
  }, iterations)
  return {
    engine: 'includes',
    hits,
    matchedTotal: matchedTotal > hits ? matchedTotal : undefined,
    timing,
  }
}

export async function benchFuse(
  contacts: Contact[],
  query: string,
  iterations: number,
  limit: number = RESULT_LIMIT
): Promise<EngineResult> {
  const fuse = new Fuse(contacts, FUSE_OPTIONS)
  await new Promise<void>((r) => setTimeout(r, 0))
  let hits = 0
  const timing = await benchYielding(() => {
    hits = fuse.search(query, { limit }).length
  }, iterations)
  return { engine: 'fuse', hits, timing }
}

export async function benchNative(
  index: FrqIndex,
  query: string,
  mode: SearchMode,
  iterations: number,
  opts: BenchOptions = {}
): Promise<EngineResult> {
  const threshold = opts.threshold ?? THRESHOLD
  const limit = opts.limit ?? RESULT_LIMIT
  let hits = 0
  const timing = await benchYielding(() => {
    const r = index.search(query, mode, threshold, limit)
    hits = r.ids.length
  }, iterations)
  return { engine: 'native', hits, timing }
}
