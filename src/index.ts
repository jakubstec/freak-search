import type { CreateIndexOptions, SearchIndex } from './createIndex';
import { createSearchIndex } from './engine';
import { createNativeIndex } from './nativeIndex';
import { useSearch, type UseSearchResult } from './useSearch';

export type {
  CreateIndexOptions,
  IndexKey,
  SearchHit,
  SearchIndex,
  SearchMatch,
  SearchOptions,
} from './createIndex';

export type {
  FreakFieldMatch,
  FreakIndex,
  FreakMatchRange,
  FreakSearchHit,
  FreakSearchOptions,
} from './FreakIndex.nitro';

export { createNativeIndex, useSearch };
export type { UseSearchResult };

export function createIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchIndex<T> {
  return createSearchIndex(documents, options);
}
