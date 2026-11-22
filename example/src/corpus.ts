export type Contact = { id: string; name: string; email: string }

export type DemoQuery = {
  key: string
  label: string
  query: string
  note: string
}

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

export function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5)
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function generateContacts(count: number, seed = 42): Contact[] {
  const rand = mulberry32(seed)
  const contacts: Contact[] = []
  for (let i = 0; i < count; i++) {
    const first = FIRST[Math.floor(rand() * FIRST.length)]
    const last = LAST[Math.floor(rand() * LAST.length)]
    const name = `${first} ${last}`
    const slug = `${first}.${last}`.toLowerCase().replace(/[^a-z0-9.]/g, '')
    contacts.push({ id: String(i + 1), name, email: `${slug}${i}@example.com` })
  }
  return contacts
}

/** Fuzzy typeahead — Bitap, same queries as poc/js/corpus.mjs. */
export const FUZZY_QUERIES: DemoQuery[] = [
  {
    key: 'typo',
    label: 'Typo',
    query: 'jhon',
    note: 'gate query',
  },
  {
    key: 'two_word',
    label: 'Two words',
    query: 'john sm',
    note: 'fuzzy',
  },
  {
    key: 'miss',
    label: 'No match',
    query: 'zzzznotfound',
    note: 'should be empty',
  },
]

/** Exact substring — native exact vs includes. */
export const EXACT_QUERIES: DemoQuery[] = [
  {
    key: 'exact',
    label: 'Exact',
    query: 'John Smith',
    note: 'substring',
  },
]

export const CORPUS_SIZES = [1000, 10000, 40000] as const
export type CorpusSize = (typeof CORPUS_SIZES)[number]
