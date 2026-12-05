import type { FreakSearchHit, FreakSearchOptions } from './FreakIndex.nitro';

export type IndexKey = string | { readonly name: string; readonly weight?: number };

export interface CreateIndexOptions<T> {
  readonly getId: (document: T) => string;
  readonly keys: readonly IndexKey[];
  readonly threshold?: number;
  readonly ignoreDiacritics?: boolean;
  readonly ignoreLocation?: boolean;
  readonly isCaseSensitive?: boolean;
  readonly includeMatches?: boolean;
  readonly minMatchCharLength?: number;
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
  setDocuments(ids: string[], fields: string[][], weights: number[]): void;
  search(query: string, options: FreakSearchOptions): FreakSearchHit[];
}

interface ParsedKey {
  readonly name: string;
  readonly weight: number;
}

function rejectUnless<T>(name: string, value: T | undefined, expected: T): void {
  if (value === undefined || Object.is(value, expected)) return;
  throw new Error(`${name} is ${String(value)}, but the native bridge only supports the default (${String(expected)})`);
}

function assertNativeDefaults(options: {
  readonly threshold?: number;
  readonly ignoreDiacritics?: boolean;
  readonly ignoreLocation?: boolean;
  readonly isCaseSensitive?: boolean;
  readonly includeMatches?: boolean;
  readonly minMatchCharLength?: number;
}): void {
  rejectUnless('threshold', options.threshold, 0.6);
  rejectUnless('ignoreDiacritics', options.ignoreDiacritics, true);
  rejectUnless('ignoreLocation', options.ignoreLocation, true);
  rejectUnless('isCaseSensitive', options.isCaseSensitive, false);
  rejectUnless('includeMatches', options.includeMatches, true);
  rejectUnless('minMatchCharLength', options.minMatchCharLength, 1);
}

export function parseKeys(keys: readonly IndexKey[]): ParsedKey[] {
  if (keys.length === 0) throw new Error('keys must contain at least one field');
  const seen = new Set<string>();
  return keys.map((key) => {
    const name = typeof key === 'string' ? key : key.name;
    // `null` is not "omitted". fuse.js rejects it; `??` would index it at weight 1.
    const weight = typeof key === 'string' ? 1 : key.weight === undefined ? 1 : key.weight;
    if (typeof name !== 'string' || name.length === 0 || name.split('.').some((part) => part.length === 0)) {
      throw new Error('key name must be a non-empty path');
    }
    if (seen.has(name)) throw new Error(`duplicate key '${name}'`);
    seen.add(name);
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error(`weight for '${name}' must be a finite number greater than 0`);
    }
    return { name, weight };
  });
}

function stringifyScalar(value: number | boolean | bigint): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  // fuse.js `baseToString` keeps the sign of -0. `String(-0)` is "0".
  if (Object.is(value, -0)) return '-0';
  return String(value);
}

export function readField(document: unknown, path: string): string {
  const parts = path.split('.');
  let current: unknown = document;
  for (const part of parts) {
    if (Array.isArray(current)) {
      throw new Error(`key '${path}' points at an array; this index stores one string per key`);
    }
    if (current == null || typeof current !== 'object') return '';
    current = (current as Record<string, unknown>)[part];
  }
  if (current == null) return '';
  if (typeof current === 'string') return current;
  if (typeof current === 'number' || typeof current === 'boolean' || typeof current === 'bigint') {
    return stringifyScalar(current);
  }
  if (Array.isArray(current)) {
    throw new Error(`key '${path}' points at an array; this index stores one string per key`);
  }
  throw new Error(`key '${path}' must be a string, number, boolean, or bigint`);
}

export function readId(id: string, index: number): string {
  if (typeof id !== 'string') throw new Error(`getId must return a string (document ${index})`);
  return id;
}

export function indexKeyNames(keys: readonly IndexKey[]): readonly string[] {
  return parseKeys(keys).map((key) => key.name);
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
  private readonly keyNames: readonly string[];
  private readonly weights: readonly number[];

  constructor(
    private readonly native: ColumnarIndex,
    private readonly getId: (document: T) => string,
    keys: readonly ParsedKey[],
  ) {
    this.keyNames = keys.map((key) => key.name);
    this.weights = keys.map((key) => key.weight);
  }

  isReady(): boolean {
    return true;
  }

  setDocuments(documents: readonly T[]): void {
    const ids = documents.map((document, index) => readId(this.getId(document), index));
    const fields = this.keyNames.map((name) => documents.map((document) => readField(document, name)));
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
): SearchIndex<T> {
  if (typeof options.getId !== 'function') throw new Error('getId is required');
  if (!Array.isArray(options.keys)) throw new Error('keys is required');
  assertNativeDefaults(options);
  const index = new DocumentIndex(native, options.getId, parseKeys(options.keys));
  index.setDocuments(documents);
  return index;
}
