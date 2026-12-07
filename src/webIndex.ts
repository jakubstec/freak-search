import Fuse, { type FuseResult } from 'fuse.js';

import { searchAllTerms, type IndexedHit } from './allTerms';
import type { CreateIndexOptions, SearchHit, SearchMatch, SearchOptions, UpdatableSearchIndex } from './createIndex';
import { DocumentReplacements } from './documentReplacements';
import { resolveIndexOptions, type ResolvedIndexOptions } from './indexOptions';
import { remapToOriginal } from './originalRanges';
import { parseKeys, projectDocuments, type ParsedKey, type ProjectedDocuments } from './projection';

const FUSE_VERSION = '7.5.0';
// First magnitude that does not fit in a 64-bit size_t. Same gate as the native bridge.
const LIMIT_ONE_PAST_MAX = 2 ** 64;

interface WebCollection extends ProjectedDocuments {
  readonly fuse: Fuse<number>;
}

function searchLimit(limit: number | undefined): number | undefined {
  if (limit === undefined) return undefined;
  if (!Number.isFinite(limit) || limit < 0 || Math.floor(limit) !== limit || !(limit < LIMIT_ONE_PAST_MAX)) {
    throw new Error('limit must be a non-negative integer');
  }
  return limit;
}

class WebIndex<T> implements UpdatableSearchIndex<T> {
  readonly ready: Promise<void> = Promise.resolve();
  private readonly keyNames: readonly string[];
  private readonly keyIndices: ReadonlyMap<string, number>;
  private collection: WebCollection;
  private readonly replacements = new DocumentReplacements<T>((documents, generation) =>
    this.publish(documents, generation),
  );

  constructor(
    documents: readonly T[],
    private readonly getId: (document: T) => string,
    private readonly keys: readonly ParsedKey[],
    private readonly options: ResolvedIndexOptions,
  ) {
    this.keyNames = keys.map((key) => key.name);
    this.keyIndices = new Map(this.keyNames.map((name, index) => [name, index]));
    this.collection = this.buildCollection(projectDocuments(documents, this.getId, this.keys));
  }

  isReady(): boolean {
    return true;
  }

  setDocuments(documents: readonly T[]): void {
    this.publish(documents, this.replacements.register());
  }

  setDocumentsAsync(documents: readonly T[]): Promise<boolean> {
    return this.replacements.enqueue(documents);
  }

  private publish(documents: readonly T[], generation: number): boolean {
    const projected = projectDocuments(documents, this.getId, this.keys);
    // A field getter can start another replacement during projection.
    if (!this.replacements.isCurrent(generation)) return false;
    const collection = this.buildCollection(projected);
    if (!this.replacements.isCurrent(generation)) return false;
    this.collection = collection;
    return true;
  }

  search(query: string, options: SearchOptions = {}): SearchHit[] {
    const collection = this.collection;
    const limit = searchLimit(options.limit);
    const maxScore = options.maxScore;
    if (this.options.queryMode === 'allTerms') {
      return searchAllTerms(query, { limit, maxScore }, this.options, this.keyNames, (term, termLimit) =>
        collection.fuse.search(term, termLimit === undefined ? undefined : { limit: termLimit }).map((hit): IndexedHit => ({
          ...this.mapHit(collection, hit),
          recordIndex: hit.refIndex,
        })),
      ).map(({ id, score, matches }) => ({ id, score, matches }));
    }
    const raw = collection.fuse.search(query, limit === undefined ? undefined : { limit });
    const ranked = maxScore === undefined || query.trim().length === 0
      ? raw
      : raw.filter((hit) => (hit.score ?? 0) <= maxScore);
    return ranked.map((hit) => this.mapHit(collection, hit));
  }

  private buildCollection({ ids, fields }: ProjectedDocuments): WebCollection {
    // Numeric references keep Fuse in object-key mode without retaining user documents.
    const references = ids.map((_id, index) => index);
    const { isCaseSensitive, ignoreDiacritics, ignoreLocation, threshold, includeMatches, minMatchCharLength } =
      this.options;
    const fuse = new Fuse(references, {
      keys: this.keys.map(({ name, weight }, index) => {
        const column = fields[index]!;
        return { name, weight, getFn: (record: number) => column[record] ?? '' };
      }),
      isCaseSensitive,
      ignoreDiacritics,
      ignoreLocation,
      threshold,
      includeMatches,
      minMatchCharLength,
      includeScore: true,
      location: 0,
      distance: 100,
      findAllMatches: false,
      shouldSort: true,
      useExtendedSearch: false,
      useTokenSearch: false,
    });
    return { ids, fields, fuse };
  }

  private mapHit(collection: WebCollection, hit: FuseResult<number>): SearchHit {
    const id = collection.ids[hit.refIndex];
    if (id === undefined) throw new Error(`missing id for document ${hit.refIndex}`);
    const matches = hit.matches?.map((match): SearchMatch => {
      const key = match.key;
      if (key === undefined) throw new Error('fuse.js match is missing a key name');
      const index = this.keyIndices.get(key);
      const text = index === undefined ? undefined : collection.fields[index]?.[hit.refIndex];
      if (text === undefined) throw new Error(`fuse.js match has no projected field for '${key}'`);
      return { key, indices: remapToOriginal(text, match.indices, this.options) };
    }) ?? [];
    return { id, score: hit.score ?? 0, matches };
  }
}

export function createWebIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): UpdatableSearchIndex<T> {
  if (Fuse.version !== FUSE_VERSION) {
    throw new Error(`web search needs fuse.js ${FUSE_VERSION} (got ${Fuse.version})`);
  }
  const getId = options.getId;
  if (typeof getId !== 'function') throw new Error('getId is required');
  const keys = options.keys;
  if (!Array.isArray(keys)) throw new Error('keys is required');
  const resolved = resolveIndexOptions(options);
  return new WebIndex(documents, getId, parseKeys(keys), resolved);
}
