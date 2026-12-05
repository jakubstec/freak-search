import { createIndexWith, type CreateIndexOptions, type SearchIndex } from './createIndex';
import { createNativeIndex } from './nativeIndex';

export function createSearchIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchIndex<T> {
  return createIndexWith(createNativeIndex(), documents, options);
}
