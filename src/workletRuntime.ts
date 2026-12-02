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

// Nitro installs HybridObject boxing on import. One runtime per index.
// The worklet queue keeps a weak reference, so an in-flight call must retain the host object until it settles.
export function createSearchRuntime(): SearchRuntime {
  const { createWorkletRuntime, runOnRuntimeAsync } = loadWorklets();
  let runtime: WorkletRuntime | undefined = createWorkletRuntime({ name: 'freak-search' });
  // The queue stores a weak ref. This set is the strong ref for calls already scheduled.
  const retained = new Set<WorkletRuntime>();
  let released = false;

  function finish(current: WorkletRuntime): void {
    retained.delete(current);
    if (released && retained.size === 0) runtime = undefined;
  }

  return {
    search(index, query, options) {
      const current = runtime;
      if (current == null || released) return Promise.resolve([]);
      retained.add(current);
      let pending: Promise<FreakSearchHit[]>;
      try {
        pending = runOnRuntimeAsync(current, searchOnWorklet, index, query, options);
      } catch (error) {
        finish(current);
        return Promise.reject(error);
      }
      return pending.then(
        (hits) => {
          finish(current);
          return hits;
        },
        (error: unknown) => {
          finish(current);
          throw error;
        },
      );
    },
    release() {
      released = true;
      if (retained.size === 0) runtime = undefined;
    },
  };
}
