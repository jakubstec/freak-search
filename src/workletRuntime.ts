import type { WorkletRuntime } from 'react-native-worklets';

import type { ColumnarIndex } from './createIndex';
import type { FreakSearchHit, FreakSearchOptions } from './FreakIndex.nitro';

type WorkletsModule = typeof import('react-native-worklets');
type WorkletIndex = Pick<ColumnarIndex, 'search'>;

function loadWorklets(): WorkletsModule {
  try {
    return require('react-native-worklets') as WorkletsModule;
  } catch (error) {
    throw new Error('useSearch requires react-native-worklets to be installed in the app', { cause: error });
  }
}

function searchOnWorklet(index: WorkletIndex, query: string, options: FreakSearchOptions): FreakSearchHit[] {
  'worklet';
  return index.search(query, options);
}

export interface SearchRuntime {
  search(index: WorkletIndex, query: string, options: FreakSearchOptions): Promise<FreakSearchHit[]>;
  release(): void;
}

// Keep one idle worker across remounts. Concurrent sessions get their own
// queue, and a released queue becomes reusable only after its last search.
let idleWorker: WorkletRuntime | undefined;

export function createSearchRuntime(): SearchRuntime {
  const { createWorkletRuntime, runOnRuntimeAsync } = loadWorklets();
  const worker = idleWorker ?? createWorkletRuntime({ name: 'freak-search' });
  idleWorker = undefined;
  let released = false;
  let pending = 0;

  function recycle(): void {
    if (released && pending === 0) idleWorker ??= worker;
  }

  return {
    async search(index, query, options) {
      if (released) return [];
      pending += 1;
      try {
        return await runOnRuntimeAsync(worker, searchOnWorklet, index, query, options);
      } finally {
        pending -= 1;
        recycle();
      }
    },
    release() {
      if (released) return;
      released = true;
      recycle();
    },
  };
}
