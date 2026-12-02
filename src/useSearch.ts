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
  readonly runtime: SearchRuntime;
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
  const searches = useRef(new LatestSearch<FreakSearchOptions, FreakSearchHit[]>());
  const [results, setResults] = useState<readonly SearchHit[]>([]);

  useEffect(() => {
    const current = session;
    const generation = searches.current;
    return () => {
      generation.invalidate(() => current.native.cancel());
      current.runtime.release();
    };
  }, [session]);

  useEffect(() => {
    if (documentsRef.current === documents) return;
    documentsRef.current = documents;
    searches.current.invalidate(() => session.native.cancel());
    session.index.setDocuments(documents);
  }, [documents, session]);

  const search = useCallback(
    (query: string, searchOptions?: SearchOptions) => {
      const publish = (_job: SearchJob<FreakSearchOptions>, hits: FreakSearchHit[]) => {
        setResults(mapNativeHits(hits, session.keyNames));
      };
      searches.current.submit(
        query,
        nativeOptions(searchOptions),
        session.index.ready,
        (job) => session.runtime.search(session.native, job.query, job.options),
        publish,
        () => session.native.cancel(),
      );
    },
    [session],
  );

  return { results, search };
}
