import {
  createWorkletRuntime,
  runOnRuntimeAsync,
  type WorkletRuntime,
} from 'react-native-worklets'

import type { FrqIndex, SearchMode, SearchResult } from './specs/FrqIndex.nitro'

type WorkletSearchPayload = {
  ids: string[]
  scores: number[]
  searchMs: number
}

/** One Worker Runtime for search dispatch (Bundle Mode). */
export function createSearchRuntime(): WorkletRuntime {
  return createWorkletRuntime('frq-search')
}

/**
 * Run `search` on a background worklet runtime. The JS thread only enqueues;
 * C++ thread pool still executes the matcher inside `search`.
 */
export function searchOnRuntime(
  runtime: WorkletRuntime,
  index: FrqIndex,
  query: string,
  mode: SearchMode,
  threshold: number,
  limit: number
): Promise<SearchResult> {
  return runOnRuntimeAsync(
    runtime,
    (
      idx: FrqIndex,
      q: string,
      m: SearchMode,
      th: number,
      lim: number
    ): WorkletSearchPayload => {
      'worklet'
      const result = idx.search(q, m, th, lim)
      return {
        ids: result.ids,
        scores: result.scores,
        searchMs: result.searchMs,
      }
    },
    index,
    query,
    mode,
    threshold,
    limit
  )
}
