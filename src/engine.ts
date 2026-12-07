import { createIndexWith, type CreateIndexOptions, type UpdatableSearchIndex } from './createIndex';
import { createDocumentReplacementRuntime } from './nativeDocumentReplacement';
import { createNativeIndex } from './nativeIndex';

export function createSearchIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): UpdatableSearchIndex<T> {
  const native = createNativeIndex();
  try {
    return createIndexWith(native, documents, options, {
      createIndex: createNativeIndex,
      createRuntime: createDocumentReplacementRuntime,
    });
  } catch (error) {
    native.dispose?.();
    throw error;
  }
}
