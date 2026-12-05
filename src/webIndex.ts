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
import { remapToOriginal, type FoldOptions } from './originalRanges';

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
// First magnitude that does not fit in a 64-bit size_t. Same gate as the native bridge.
const LIMIT_ONE_PAST_MAX = 2 ** 64;

function searchLimit(limit: number | undefined): number | undefined {
  if (limit === undefined) return undefined;
  if (!Number.isFinite(limit) || limit < 0 || Math.floor(limit) !== limit || !(limit < LIMIT_ONE_PAST_MAX)) {
    throw new Error('limit must be a non-negative integer');
  }
  return limit;
}

function fieldAt(document: unknown, path: string | string[]): string {
  return readField(document, typeof path === 'string' ? path : path.join('.'));
}

function matchesOf(
  result: FuseResult<unknown>,
  includeMatches: boolean,
  fold: FoldOptions,
): SearchMatch[] {
  if (!includeMatches || result.matches == null) return [];
  return result.matches.map((match) => {
    if (typeof match.key !== 'string') throw new Error('fuse.js match is missing a key name');
    const raw = match.indices.map((range) => [range[0], range[1]] as const);
    return {
      key: match.key,
      indices: remapToOriginal(fieldAt(result.item, match.key), raw, fold),
    };
  });
}

class WebIndex<T> implements SearchIndex<T> {
  readonly ready: Promise<void> = Promise.resolve();
  private readonly fuse: Fuse<T>;
  private readonly includeMatches: boolean;
  private readonly fold: FoldOptions;
  private readonly keyNames: readonly string[];
  private ids: string[] = [];
  private documents: readonly T[] = [];

  constructor(
    documents: readonly T[],
    private readonly getId: (document: T) => string,
    keys: ReturnType<typeof parseKeys>,
    options: CreateIndexOptions<T>,
  ) {
    this.keyNames = keys.map((key) => key.name);
    this.includeMatches = options.includeMatches ?? FUSE_DEFAULTS.includeMatches;
    this.fold = {
      isCaseSensitive: options.isCaseSensitive ?? FUSE_DEFAULTS.isCaseSensitive,
      ignoreDiacritics: options.ignoreDiacritics ?? FUSE_DEFAULTS.ignoreDiacritics,
    };
    const ids = this.capture(documents);
    const owned = documents.slice();
    this.fuse = new Fuse(owned, {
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
    this.ids = ids;
    this.documents = owned;
  }

  isReady(): boolean {
    return true;
  }

  // Ids and field strings are fixed here. fuse.js assigns its document list before
  // indexing, so a later throw would search new objects with the previous index.
  setDocuments(documents: readonly T[]): void {
    const ids = this.capture(documents);
    const owned = documents.slice();
    try {
      this.fuse.setCollection(owned);
    } catch (error) {
      this.fuse.setCollection(this.documents);
      throw error;
    }
    this.ids = ids;
    this.documents = owned;
  }

  search(query: string, options: SearchOptions = {}): SearchHit[] {
    const limit = searchLimit(options.limit);
    const raw = this.fuse.search(query, limit !== undefined ? { limit } : undefined);
    const maxScore = options.maxScore;
    const ranked = maxScore !== undefined && query.trim().length > 0 ? raw.filter((hit) => (hit.score ?? 0) <= maxScore) : raw;
    return ranked.map((hit) => {
      const id = this.ids[hit.refIndex];
      if (id === undefined) throw new Error(`missing id for document ${hit.refIndex}`);
      return {
        id,
        score: hit.score ?? 0,
        matches: matchesOf(hit, this.includeMatches, this.fold),
      };
    });
  }

  private capture(documents: readonly T[]): string[] {
    const ids = documents.map((document, index) => readId(this.getId(document), index));
    for (const name of this.keyNames) {
      for (const document of documents) readField(document, name);
    }
    return ids;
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
