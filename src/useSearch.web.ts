import { useCallback, useEffect, useRef, useState } from 'react';

import type { CreateIndexOptions, SearchHit, SearchIndex, SearchOptions } from './createIndex';
import type { UseSearchResult } from './useSearch';
import { createWebIndex } from './webIndex';

export function useSearch<T>(documents: readonly T[], options: CreateIndexOptions<T>): UseSearchResult {
  const indexRef = useRef<SearchIndex<T> | null>(null);
  if (indexRef.current == null) indexRef.current = createWebIndex(documents, options);
  const index = indexRef.current;

  const documentsRef = useRef(documents);
  const requestRef = useRef<{ query: string; options?: SearchOptions } | null>(null);
  const alive = useRef(true);
  const [results, setResults] = useState<readonly SearchHit[]>([]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (documentsRef.current === documents) return;
    documentsRef.current = documents;
    index.setDocuments(documents);
    setResults([]);
    const pending = requestRef.current;
    if (pending && alive.current) setResults(index.search(pending.query, pending.options));
  }, [documents, index]);

  const search = useCallback(
    (query: string, searchOptions?: SearchOptions) => {
      if (!alive.current) return;
      requestRef.current = { query, options: searchOptions };
      setResults(index.search(query, searchOptions));
    },
    [index],
  );

  return { results, search };
}
