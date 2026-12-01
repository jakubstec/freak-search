import { NitroModules } from 'react-native-nitro-modules';

import { createIndexWith, type CreateIndexOptions, type SearchIndex } from './createIndex';
import type { FreakIndex } from './FreakIndex.nitro';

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

export function createNativeIndex(): FreakIndex {
  return NitroModules.createHybridObject<FreakIndex>('FreakIndex');
}

export function createIndex<T>(documents: readonly T[], options: CreateIndexOptions<T>): SearchIndex<T> {
  return createIndexWith(createNativeIndex(), documents, options);
}
