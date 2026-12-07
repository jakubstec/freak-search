import { DocumentReplacements } from './documentReplacements';
import type { FreakIndexOptions, FreakSearchHit, FreakSearchOptions } from './FreakIndex.nitro';
import { assertDefaultIndexOptions, resolveIndexOptions } from './indexOptions';
import { parseKeys, projectDocuments, readField, readId, type ParsedKey } from './projection';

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

export interface UpdatableSearchIndex<T> extends SearchIndex<T> {
  setDocumentsAsync(documents: readonly T[]): Promise<boolean>;
}

/** Subset of the Nitro object the document API calls. Tests pass a fake. */
export interface ColumnarIndex {
  dispose?(): void;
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

interface ReplacementCandidate {
  readonly index: ColumnarIndex;
  begin(recordCount: number, fieldCount: number): void;
  append(column: number, offset: number, values: string[]): void;
  finish(weights: number[]): Promise<void>;
  discard(): Promise<void>;
}

export interface DocumentReplacementRuntime {
  createCandidate(options: FreakIndexOptions): Promise<ReplacementCandidate>;
  yieldToReactNative(): Promise<void>;
  retire(index: ColumnarIndex): Promise<void>;
}

interface NativeReplacement {
  createIndex(): ColumnarIndex;
  createRuntime(index: ColumnarIndex): DocumentReplacementRuntime | undefined;
}

interface ActiveHandle {
  readonly index: ColumnarIndex;
  readers: number;
}

const MAX_CHUNK_SIZE = 2048;
const TURN_BUDGET_MS = 4;

function projectionTime(): number {
  const { performance } = globalThis as { performance?: { now(): number } };
  return performance?.now() ?? Date.now();
}

function configureIndex(index: ColumnarIndex, options: FreakIndexOptions): void {
  if (index.configure === undefined) assertDefaultIndexOptions(options);
  else index.configure(options);
}

class DocumentIndex<T> implements UpdatableSearchIndex<T> {
  readonly ready: Promise<void> = Promise.resolve();
  readonly keyNames: readonly string[];
  private readonly weights: number[];
  private active: ActiveHandle;
  private runtime: DocumentReplacementRuntime | null | undefined;
  private readonly replacements = new DocumentReplacements<T>((documents, generation) =>
    this.replaceDocuments(documents, generation),
  );

  constructor(
    native: ColumnarIndex,
    private readonly getId: (document: T) => string,
    private readonly keys: readonly ParsedKey[],
    private readonly options: FreakIndexOptions,
    private readonly replacement?: NativeReplacement,
  ) {
    this.active = { index: native, readers: 0 };
    this.keyNames = keys.map((key) => key.name);
    this.weights = keys.map((key) => key.weight);
  }

  isReady(): boolean {
    return true;
  }

  setDocuments(documents: readonly T[]): void {
    this.replaceSynchronously(documents, this.replacements.register());
  }

  private replaceSynchronously(documents: readonly T[], generation: number): boolean {
    const { ids, fields } = projectDocuments(documents, this.getId, this.keys);
    if (!this.replacements.isCurrent(generation)) return false;

    // A search can be suspended in a user-supplied option getter. Keep its snapshot intact.
    if (this.active.readers === 0 || this.replacement === undefined) {
      this.active.index.setDocuments(ids, fields, this.weights.slice());
      return true;
    }

    const candidate = this.replacement.createIndex();
    try {
      configureIndex(candidate, this.options);
      candidate.setDocuments(ids, fields, this.weights.slice());
      if (!this.replacements.isCurrent(generation)) {
        this.retire(candidate);
        return false;
      }
      this.publish(candidate);
      return true;
    } catch (error) {
      this.retire(candidate);
      throw error;
    }
  }

  setDocumentsAsync(documents: readonly T[]): Promise<boolean> {
    return this.replacements.enqueue(documents);
  }

  private replaceDocuments(documents: readonly T[], generation: number): boolean | Promise<boolean> {
    if (this.runtime === undefined) {
      this.runtime = this.replacement?.createRuntime(this.active.index) ?? null;
    }
    if (!this.replacements.isCurrent(generation)) return false;
    return this.runtime === null
      ? this.replaceSynchronously(documents, generation)
      : this.replaceAsynchronously(documents, generation, this.runtime);
  }

  private async replaceAsynchronously(
    documents: readonly T[],
    generation: number,
    runtime: DocumentReplacementRuntime,
  ): Promise<boolean> {
    const isCurrent = () => this.replacements.isCurrent(generation);
    const candidate = await runtime.createCandidate(this.options);
    let published = false;
    try {
      if (!isCurrent()) return false;
      const getId = this.getId;
      const length = documents.length;
      const columnCount = this.keys.length + 1;
      candidate.begin(length, this.keys.length);
      let column = 0;
      let offset = 0;
      while (length > 0 && column < columnCount) {
        if (!isCurrent()) return false;
        const deadline = projectionTime() + TURN_BUDGET_MS;
        do {
          const key = this.keys[column - 1];
          const count = Math.min(MAX_CHUNK_SIZE, length - offset);
          const values = new Array<string>(count);
          for (let i = 0; i < count; i += 1) {
            const row = offset + i;
            if (!(row in documents)) throw new Error(`expected a dense collection (document ${row})`);
            const document = documents[row]!;
            values[i] = key === undefined ? readId(getId(document), row) : readField(document, key);
          }
          if (!isCurrent()) return false;
          candidate.append(column, offset, values);
          offset += count;
          if (offset === length) {
            column += 1;
            offset = 0;
          }
        } while (column < columnCount && projectionTime() < deadline);
        if (column < columnCount) await runtime.yieldToReactNative();
      }
      if (!isCurrent()) return false;
      await candidate.finish(this.weights);
      if (!isCurrent()) return false;
      this.publish(candidate.index);
      published = true;
      return true;
    } finally {
      if (!published) await candidate.discard();
    }
  }

  private publish(index: ColumnarIndex): void {
    const previous = this.active;
    this.active = { index, readers: 0 };
    if (previous.readers === 0) this.retire(previous.index);
  }

  private retire(index: ColumnarIndex): void {
    if (this.runtime) {
      void this.runtime.retire(index).catch(() => {
        // The native wrapper also releases its resources when collected.
      });
    } else {
      index.dispose?.();
    }
  }

  search(query: string, options: SearchOptions = {}): SearchHit[] {
    const handle = this.active;
    handle.readers += 1;
    try {
      const { limit, maxScore } = options;
      const nativeOptions: { limit?: number; maxScore?: number } = {};
      if (limit !== undefined) nativeOptions.limit = limit;
      if (maxScore !== undefined) nativeOptions.maxScore = maxScore;
      return mapNativeHits(handle.index.search(query, nativeOptions), this.keyNames);
    } finally {
      handle.readers -= 1;
      if (handle.readers === 0 && handle !== this.active) this.retire(handle.index);
    }
  }
}

export function createIndexWith<T>(
  native: ColumnarIndex,
  documents: readonly T[],
  options: CreateIndexOptions<T>,
  replacement?: NativeReplacement,
): DocumentIndex<T> {
  const { getId } = options;
  if (typeof getId !== 'function') throw new Error('getId is required');
  const { keys: indexKeys } = options;
  if (!Array.isArray(indexKeys)) throw new Error('keys is required');
  const resolvedOptions = resolveIndexOptions(options);
  const keys = parseKeys(indexKeys);
  configureIndex(native, resolvedOptions);
  const index = new DocumentIndex(native, getId, keys, resolvedOptions, replacement);
  index.setDocuments(documents);
  return index;
}
