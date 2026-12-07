import type { FreakIndexOptions, FreakSearchHit, FreakSearchOptions } from './FreakIndex.nitro';
import { assertDefaultIndexOptions, resolveIndexOptions } from './indexOptions';
import { parseKeys, projectDocuments, type ParsedKey } from './projection';

export type IndexKey = string | { readonly name: string; readonly weight?: number };

export interface CreateIndexOptions<T> extends Partial<FreakIndexOptions> {
  readonly getId: (document: T) => string;
  readonly keys: readonly IndexKey[];
}

export interface SearchOptions {
  readonly limit?: number;
  readonly maxScore?: number;
}

export interface SearchMatch {
  readonly key: string;
  readonly indices: readonly (readonly [number, number])[];
}

export interface SearchHit {
  readonly id: string;
  readonly score: number;
  readonly matches: readonly SearchMatch[];
}

export interface SearchIndex<T> {
  readonly ready: Promise<void>;
  isReady(): boolean;
  setDocuments(documents: readonly T[]): void;
  search(query: string, options?: SearchOptions): SearchHit[];
}

/** Subset of the Nitro object the document API calls. Tests pass a fake. */
export interface ColumnarIndex {
  configure?(options: FreakIndexOptions): void;
  setDocuments(ids: string[], fields: string[][], weights: number[]): void;
  search(query: string, options: FreakSearchOptions): FreakSearchHit[];
}

// The bridge labels a match with the column index ("0"), not the key path.
export function mapNativeHits(hits: readonly FreakSearchHit[], keyNames: readonly string[]): SearchHit[] {
  return hits.map((hit) => ({
    id: hit.id,
    score: hit.score,
    matches: hit.matches.map((match) => {
      const index = Number(match.key);
      const key = keyNames[index];
      if (!Number.isInteger(index) || String(index) !== match.key || key === undefined) {
        throw new Error(`native match key '${match.key}' is not a column index`);
      }
      return {
        key,
        indices: match.indices.map((range) => [range.start, range.end] as const),
      };
    }),
  }));
}

class DocumentIndex<T> implements SearchIndex<T> {
  readonly ready: Promise<void> = Promise.resolve();
  readonly keyNames: readonly string[];
  private readonly weights: readonly number[];

  constructor(
    private readonly native: ColumnarIndex,
    private readonly getId: (document: T) => string,
    private readonly keys: readonly ParsedKey[],
  ) {
    this.keyNames = keys.map((key) => key.name);
    this.weights = keys.map((key) => key.weight);
  }

  isReady(): boolean {
    return true;
  }

  setDocuments(documents: readonly T[]): void {
    const { ids, fields } = projectDocuments(documents, this.getId, this.keys);
    this.native.setDocuments(ids, fields, this.weights.slice());
  }

  search(query: string, options: SearchOptions = {}): SearchHit[] {
    const nativeOptions: { limit?: number; maxScore?: number } = {};
    if (options.limit !== undefined) nativeOptions.limit = options.limit;
    if (options.maxScore !== undefined) nativeOptions.maxScore = options.maxScore;
    return mapNativeHits(this.native.search(query, nativeOptions), this.keyNames);
  }
}

export function createIndexWith<T>(
  native: ColumnarIndex,
  documents: readonly T[],
  options: CreateIndexOptions<T>,
): DocumentIndex<T> {
  if (typeof options.getId !== 'function') throw new Error('getId is required');
  if (!Array.isArray(options.keys)) throw new Error('keys is required');
  const resolvedOptions = resolveIndexOptions(options);
  const keys = parseKeys(options.keys);
  if (native.configure === undefined) assertDefaultIndexOptions(resolvedOptions);
  else native.configure(resolvedOptions);
  const index = new DocumentIndex(native, options.getId, keys);
  index.setDocuments(documents);
  return index;
}
