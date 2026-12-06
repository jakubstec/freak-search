import { createIndexWith, type ColumnarIndex, type CreateIndexOptions } from '../createIndex';
import type { FreakSearchOptions } from '../FreakIndex.nitro';
import { measure, summarize, type SampleSummary } from './stats';

export interface BenchMetadata {
  readonly deviceModel: string;
  readonly osVersion: string;
  readonly platform: string;
  readonly dev: boolean;
  readonly buildConfiguration: string;
  readonly hermesVersion: string | null;
  readonly jsEngine: string;
}

export interface BenchReport {
  readonly kind: 'freak-search-bench';
  readonly percentile: 'type7';
  readonly metadata: BenchMetadata;
  readonly corpusSize: number;
  readonly query: string;
  readonly limit: number;
  readonly hitCount: number;
  readonly threads: readonly { readonly threads: number; readonly indexBuild: SampleSummary; readonly search: SampleSummary }[];
  readonly worklet: { readonly threads: number; readonly dispatch: SampleSummary; readonly timeToResult: SampleSummary };
  readonly fuse: { readonly search: SampleSummary };
}

export interface NativeBenchIndex extends ColumnarIndex {
  setThreadCount(threads: number): void;
  threadCount(): number;
}

export interface BenchRequest<T, TIndex extends NativeBenchIndex = NativeBenchIndex> {
  readonly documents: readonly T[];
  readonly options: CreateIndexOptions<T>;
  readonly query: string;
  readonly limit: number;
  readonly threadCounts: readonly number[];
  readonly buildIterations: number;
  readonly searchIterations: number;
  readonly metadata: BenchMetadata;
  readonly now: () => number;
  readonly openNative: () => TIndex;
  readonly releaseNative?: (index: TIndex) => void;
  readonly openWorklet: () => {
    search(index: ColumnarIndex, query: string, options: FreakSearchOptions): Promise<unknown>;
    release(): void;
  };
  readonly searchWithFuse: () => void;
}

function requireText(name: string, value: string): void {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${name} is empty`);
}

export function assertBenchMetadata(metadata: BenchMetadata): void {
  requireText('deviceModel', metadata.deviceModel);
  requireText('osVersion', metadata.osVersion);
  requireText('platform', metadata.platform);
  requireText('buildConfiguration', metadata.buildConfiguration);
  requireText('jsEngine', metadata.jsEngine);
  if (typeof metadata.dev !== 'boolean') throw new Error('dev must be a boolean');
  if (metadata.hermesVersion !== null && typeof metadata.hermesVersion !== 'string') {
    throw new Error('hermesVersion must be a string or null');
  }
}

export async function runBenchmark<T, TIndex extends NativeBenchIndex = NativeBenchIndex>(request: BenchRequest<T, TIndex>): Promise<BenchReport> {
  assertBenchMetadata(request.metadata);
  if (!Number.isInteger(request.buildIterations) || request.buildIterations < 1) throw new Error('buildIterations must be an integer >= 1');
  if (!Number.isInteger(request.searchIterations) || request.searchIterations < 1) {
    throw new Error('searchIterations must be an integer >= 1');
  }
  if (request.threadCounts.length === 0) throw new Error('threadCounts must not be empty');
  if (request.query.length === 0) throw new Error('query is empty');
  if (!Number.isInteger(request.limit) || request.limit < 0) throw new Error('limit must be a non-negative integer');

  const searchOptions = { limit: request.limit };
  const threads = [];
  let hitCount = 0;
  for (const count of request.threadCounts) {
    if (!Number.isInteger(count) || count < 1) throw new Error('thread count must be an integer >= 1');
    const native = request.openNative();
    try {
      native.setThreadCount(count);
      // Empty load locks the pool. The timed calls are the real setDocuments across the bridge.
      const index = createIndexWith(native, [], request.options);
      const indexBuild = summarize(measure(request.buildIterations, request.now, () => index.setDocuments(request.documents)));
      const search = summarize(
        measure(request.searchIterations, request.now, () => {
          hitCount = index.search(request.query, searchOptions).length;
        }),
      );
      threads.push({ threads: native.threadCount(), indexBuild, search });
    } finally {
      request.releaseNative?.(native);
    }
  }

  const workletNative = request.openNative();
  let worklet: BenchReport['worklet'];
  try {
    createIndexWith(workletNative, request.documents, request.options);
    const runtime = request.openWorklet();
    const dispatch: number[] = [];
    const timeToResult: number[] = [];
    try {
      for (let i = 0; i < request.searchIterations; i += 1) {
        // Dispatch is the React JS thread inside the enqueue. Time-to-result waits until the scan finishes.
        const wallStart = request.now();
        const blockStart = request.now();
        const pending = runtime.search(workletNative, request.query, searchOptions);
        let blockEnd: number;
        let hits: unknown;
        try {
          blockEnd = request.now();
        } finally {
          hits = await pending;
        }
        const wallEnd = request.now();
        if (!Array.isArray(hits)) throw new Error('worklet search did not return a list');
        dispatch.push(blockEnd - blockStart);
        timeToResult.push(wallEnd - wallStart);
      }
    } finally {
      runtime.release();
    }
    worklet = { threads: workletNative.threadCount(), dispatch: summarize(dispatch), timeToResult: summarize(timeToResult) };
  } finally {
    request.releaseNative?.(workletNative);
  }

  return {
    kind: 'freak-search-bench',
    percentile: 'type7',
    metadata: request.metadata,
    corpusSize: request.documents.length,
    query: request.query,
    limit: request.limit,
    hitCount,
    threads,
    worklet,
    fuse: { search: summarize(measure(request.searchIterations, request.now, () => request.searchWithFuse())) },
  };
}
