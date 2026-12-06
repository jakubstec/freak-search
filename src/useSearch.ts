import { useCallback, useEffect, useRef, useState } from 'react';

import {
  createIndexWith,
  indexKeyNames,
  mapNativeHits,
  type CreateIndexOptions,
  type SearchHit,
  type SearchOptions,
} from './createIndex';
import type { FreakSearchHit, FreakSearchOptions } from './FreakIndex.nitro';
import { createNativeIndex } from './nativeIndex';
import { LatestSearch } from './searchGeneration';
import { createSearchRuntime, type SearchRuntime } from './workletRuntime';

export interface UseSearchResult {
  readonly results: readonly SearchHit[];
  readonly search: (query: string, options?: SearchOptions) => void;
}

interface SearchSession<T> {
  readonly native: ReturnType<typeof createNativeIndex>;
  readonly index: ReturnType<typeof createIndexWith<T>>;
  readonly runtime: SearchRuntime;
  pending: Promise<void> | null;
  readonly keyNames: readonly string[];
}

function nativeOptions(options: SearchOptions | undefined): FreakSearchOptions {
  const native: { limit?: number; maxScore?: number } = {};
  if (options?.limit !== undefined) native.limit = options.limit;
  if (options?.maxScore !== undefined) native.maxScore = options.maxScore;
  return native;
}

function openSession<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchSession<T> {
  const keyNames = indexKeyNames(options.keys);
  const native = createNativeIndex();
  try {
    return {
      native,
      index: createIndexWith(native, documents, options),
      runtime: createSearchRuntime(),
      pending: null,
      keyNames,
    };
  } catch (error) {
    native.dispose();
    throw error;
  }
}

export function useSearch<T>(documents: readonly T[], options: CreateIndexOptions<T>): UseSearchResult {
  const sessionRef = useRef<SearchSession<T> | null>(null);
  const documentsRef = useRef(documents);
  const initialOptions = useRef(options);
  const requestRef = useRef<{ query: string; options: FreakSearchOptions } | null>(null);
  const searches = useRef(new LatestSearch<FreakSearchOptions, FreakSearchHit[]>());
  const [results, setResults] = useState<readonly SearchHit[]>([]);

  const enqueue = useCallback((query: string, searchOptions: FreakSearchOptions) => {
    requestRef.current = { query, options: searchOptions };
    const session = sessionRef.current;
    if (!session) return;
    searches.current.submit(
      query,
      searchOptions,
      session.index.ready,
      (job) => {
        const result = session.runtime.search(session.native, job.query, job.options);
        session.pending = result.then(() => {}, () => {});
        return result;
      },
      (_job, hits) => setResults(mapNativeHits(hits, session.keyNames)),
      () => session.native.cancel(),
    );
  }, []);

  useEffect(() => {
    const session = openSession(documentsRef.current, initialOptions.current);
    const generation = searches.current;
    sessionRef.current = session;
    const pending = requestRef.current;
    if (pending) enqueue(pending.query, pending.options);
    return () => {
      sessionRef.current = null;
      generation.invalidate(() => session.native.cancel());
      session.runtime.release();
      // The scheduler allows one scan per session. Both outcomes release the
      // Nitro wrapper after its last scheduled call has finished using it.
      const dispose = () => session.native.dispose();
      if (session.pending) void session.pending.then(dispose);
      else dispose();
    };
  }, [enqueue]);

  useEffect(() => {
    const session = sessionRef.current;
    if (!session || documentsRef.current === documents) return;
    searches.current.invalidate(() => session.native.cancel());
    session.index.setDocuments(documents);
    documentsRef.current = documents;
    setResults([]);
    const pending = requestRef.current;
    if (pending) enqueue(pending.query, pending.options);
  }, [documents, enqueue]);

  const search = useCallback((query: string, searchOptions?: SearchOptions) => {
    enqueue(query, nativeOptions(searchOptions));
  }, [enqueue]);

  return { results, search };
}
