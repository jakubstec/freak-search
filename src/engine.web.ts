import { type CreateIndexOptions, type SearchIndex } from './createIndex';
import { createWebIndex } from './webIndex';

export function createSearchIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchIndex<T> {
  return createWebIndex(documents, options);
}
