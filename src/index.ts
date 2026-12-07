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
  FreakIndexOptions,
  FreakMatchRange,
  FreakSearchHit,
  FreakSearchOptions,
  QueryMode,
} from './FreakIndex.nitro';

export { createNativeIndex, useSearch };
export type { UseSearchResult };

export { readJsEngine, threadCountsForHardware, percentile, summarize } from './bench/stats';
export { assertBenchMetadata, runBenchmark } from './bench/runBenchmark';
export type { BenchMetadata, BenchReport, BenchRequest, NativeBenchIndex } from './bench/runBenchmark';

export function createIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchIndex<T> {
  return createSearchIndex(documents, options);
}
