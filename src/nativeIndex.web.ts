import type { FreakIndex } from './FreakIndex.nitro';

export function createNativeIndex(): FreakIndex {
  throw new Error('createNativeIndex is the native engine. On web, call createIndex.');
}
