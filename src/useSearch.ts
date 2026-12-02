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
import { LatestSearch, type SearchJob } from './searchGeneration';
import { createSearchRuntime, type SearchRuntime } from './workletRuntime';

export interface UseSearchResult {
  readonly results: readonly SearchHit[];
  readonly search: (query: string, options?: SearchOptions) => void;
}

interface SearchSession<T> {
  readonly native: ReturnType<typeof createNativeIndex>;
  readonly index: ReturnType<typeof createIndexWith<T>>;
  runtime: SearchRuntime | null;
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
  return {
    native,
    index: createIndexWith(native, documents, options),
    runtime: createSearchRuntime(),
    keyNames,
  };
}

export function useSearch<T>(documents: readonly T[], options: CreateIndexOptions<T>): UseSearchResult {
  const sessionRef = useRef<SearchSession<T> | null>(null);
  if (sessionRef.current == null) sessionRef.current = openSession(documents, options);
  const session = sessionRef.current;

  const documentsRef = useRef(documents);
  const requestRef = useRef<{ query: string; options: FreakSearchOptions } | null>(null);
  const alive = useRef(true);
  const searches = useRef(new LatestSearch<FreakSearchOptions, FreakSearchHit[]>());
  const [results, setResults] = useState<readonly SearchHit[]>([]);

  const enqueueRef = useRef<(query: string, options: FreakSearchOptions) => void>(() => {});
  enqueueRef.current = (query: string, options: FreakSearchOptions) => {
    requestRef.current = { query, options };
    const publish = (_job: SearchJob<FreakSearchOptions>, hits: FreakSearchHit[]) => {
      if (!alive.current) return;
      setResults(mapNativeHits(hits, session.keyNames));
    };
    searches.current.submit(
      query,
      options,
      session.index.ready,
      (job) => {
        const runtime = session.runtime;
        if (runtime == null) return Promise.reject(new Error('search runtime is not ready'));
        return runtime.search(session.native, job.query, job.options);
      },
      publish,
      () => session.native.cancel(),
    );
  };

  useEffect(() => {
    const current = session;
    const generation = searches.current;
    alive.current = true;
    const created = current.runtime == null;
    if (current.runtime == null) current.runtime = createSearchRuntime();
    const pending = requestRef.current;
    if (created && pending) enqueueRef.current(pending.query, pending.options);
    return () => {
      alive.current = false;
      generation.invalidate(() => current.native.cancel());
      const runtime = current.runtime;
      current.runtime = null;
      runtime?.release();
    };
  }, [session]);

  useEffect(() => {
    if (documentsRef.current === documents) return;
    documentsRef.current = documents;
    searches.current.invalidate(() => session.native.cancel());
    session.index.setDocuments(documents);
    setResults([]);
    const pending = requestRef.current;
    if (pending) enqueueRef.current(pending.query, pending.options);
  }, [documents, session]);

  const search = useCallback((query: string, searchOptions?: SearchOptions) => {
    if (!alive.current) return;
    enqueueRef.current(query, nativeOptions(searchOptions));
  }, []);

  return { results, search };
}
