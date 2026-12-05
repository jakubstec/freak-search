import Fuse, { type FuseResult } from 'fuse.js';

import {
  parseKeys,
  readField,
  readId,
  type CreateIndexOptions,
  type SearchHit,
  type SearchIndex,
  type SearchMatch,
  type SearchOptions,
} from './createIndex';

// fuse.js itself defaults ignoreDiacritics and ignoreLocation to false.
// Both are on for this package, so every option passed to Fuse is set here.
const FUSE_DEFAULTS = {
  isCaseSensitive: false,
  ignoreDiacritics: true,
  ignoreLocation: true,
  distance: 100,
  location: 0,
  threshold: 0.6,
  includeMatches: true,
  includeScore: true,
  findAllMatches: false,
  minMatchCharLength: 1,
  shouldSort: true,
  useExtendedSearch: false,
  useTokenSearch: false,
} as const;

const FUSE_VERSION = '7.5.0';

function fieldAt(document: unknown, path: string | string[]): string {
  return readField(document, typeof path === 'string' ? path : path.join('.'));
}

function matchesOf(result: FuseResult<unknown>, includeMatches: boolean): SearchMatch[] {
  if (!includeMatches || result.matches == null) return [];
  return result.matches.map((match) => {
    if (typeof match.key !== 'string') throw new Error('fuse.js match is missing a key name');
    return {
      key: match.key,
      indices: match.indices.map((range) => [range[0], range[1]] as const),
    };
  });
}

class WebIndex<T> implements SearchIndex<T> {
  readonly ready: Promise<void> = Promise.resolve();
  private readonly fuse: Fuse<T>;
  private readonly includeMatches: boolean;

  constructor(
    documents: readonly T[],
    private readonly getId: (document: T) => string,
    keys: ReturnType<typeof parseKeys>,
    options: CreateIndexOptions<T>,
  ) {
    this.includeMatches = options.includeMatches ?? FUSE_DEFAULTS.includeMatches;
    this.fuse = new Fuse(documents, {
      ...FUSE_DEFAULTS,
      keys,
      isCaseSensitive: options.isCaseSensitive ?? FUSE_DEFAULTS.isCaseSensitive,
      ignoreDiacritics: options.ignoreDiacritics ?? FUSE_DEFAULTS.ignoreDiacritics,
      ignoreLocation: options.ignoreLocation ?? FUSE_DEFAULTS.ignoreLocation,
      threshold: options.threshold ?? FUSE_DEFAULTS.threshold,
      includeMatches: this.includeMatches,
      minMatchCharLength: options.minMatchCharLength ?? FUSE_DEFAULTS.minMatchCharLength,
      getFn: fieldAt,
    });
  }

  isReady(): boolean {
    return true;
  }

  setDocuments(documents: readonly T[]): void {
    this.fuse.setCollection(documents);
  }

  search(query: string, options: SearchOptions = {}): SearchHit[] {
    const raw = this.fuse.search(query, options.limit !== undefined ? { limit: options.limit } : undefined);
    const maxScore = options.maxScore;
    const ranked = maxScore !== undefined && query.trim().length > 0 ? raw.filter((hit) => (hit.score ?? 0) <= maxScore) : raw;
    return ranked.map((hit) => ({
      id: readId(this.getId(hit.item), hit.refIndex),
      score: hit.score ?? 0,
      matches: matchesOf(hit, this.includeMatches),
    }));
  }
}

export function createWebIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchIndex<T> {
  if (Fuse.version !== FUSE_VERSION) {
    throw new Error(`web search needs fuse.js ${FUSE_VERSION} (got ${Fuse.version})`);
  }
  if (typeof options.getId !== 'function') throw new Error('getId is required');
  if (!Array.isArray(options.keys)) throw new Error('keys is required');
  return new WebIndex(documents, options.getId, parseKeys(options.keys), options);
}
