import type { WorkletRuntime } from 'react-native-worklets';

import type { ColumnarIndex } from './createIndex';
import type { FreakSearchHit, FreakSearchOptions } from './FreakIndex.nitro';

type WorkletsModule = typeof import('react-native-worklets');

function loadWorklets(): WorkletsModule {
  try {
    return require('react-native-worklets') as WorkletsModule;
  } catch (error) {
    throw new Error('useSearch requires react-native-worklets to be installed in the app', { cause: error });
  }
}

function searchOnWorklet(index: ColumnarIndex, query: string, options: FreakSearchOptions): FreakSearchHit[] {
  'worklet';
  return index.search(query, options);
}

export interface SearchRuntime {
  search(index: ColumnarIndex, query: string, options: FreakSearchOptions): Promise<FreakSearchHit[]>;
  release(): void;
}

// Nitro installs HybridObject boxing on import. One runtime per index; dropping it runs the host destructor.
export function createSearchRuntime(): SearchRuntime {
  const { createWorkletRuntime, runOnRuntimeAsync } = loadWorklets();
  let runtime: WorkletRuntime | undefined = createWorkletRuntime({ name: 'freak-search' });
  return {
    search(index, query, options) {
      if (runtime == null) return Promise.resolve([]);
      return runOnRuntimeAsync(runtime, searchOnWorklet, index, query, options);
    },
    release() {
      runtime = undefined;
    },
  };
}
