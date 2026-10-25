import { NitroModules } from 'react-native-nitro-modules'

import { installWorkletsSupport } from './installWorkletsSupport'
import type { FrqIndex } from './specs/FrqIndex.nitro'

installWorkletsSupport()

export type {
  ContactDocument,
  FrqIndex,
  SearchMode,
  SearchResult,
} from './specs/FrqIndex.nitro'

export { createSearchRuntime, searchOnRuntime } from './workletSearch'

export function createFrqIndex(): FrqIndex {
  return NitroModules.createHybridObject<FrqIndex>('FrqIndex')
}
