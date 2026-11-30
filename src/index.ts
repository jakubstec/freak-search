import { NitroModules } from 'react-native-nitro-modules';

import type { FreakIndex } from './FreakIndex.nitro';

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
