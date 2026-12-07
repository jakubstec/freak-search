import { type CreateIndexOptions, type UpdatableSearchIndex } from './createIndex';
import { createWebIndex } from './webIndex';

export function createSearchIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): UpdatableSearchIndex<T> {
  return createWebIndex(documents, options);
}
