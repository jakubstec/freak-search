import { describe, expect, test } from '@jest/globals';

import type { BenchMetadata, BenchRequest, NativeBenchIndex } from '../bench/runBenchmark';
import { runBenchmark } from '../bench/runBenchmark';
import { percentile, readJsEngine, threadCountsForHardware } from '../bench/stats';

const metadata: BenchMetadata = {
  deviceModel: 'iPhone15,2',
  osVersion: '18.0',
  platform: 'ios',
  dev: true,
  buildConfiguration: 'Debug',
  hermesVersion: '0.12.0',
  jsEngine: 'hermes',
};

function request(now: () => number): BenchRequest<{ id: string; name: string }> {
  const native = (): NativeBenchIndex => {
    let threads = 8;
    return {
      setThreadCount(next) {
        threads = next;
      },
      threadCount: () => threads,
      setDocuments() {},
      search: () => [{ id: '2', score: 0, matches: [] }],
    };
  };
  return {
    documents: [
      { id: '1', name: 'John Smith' },
      { id: '2', name: 'Jon Snow' },
    ],
    options: { getId: (contact) => contact.id, keys: ['name'] },
    query: 'jhon',
    limit: 20,
    threadCounts: [1],
    buildIterations: 1,
    searchIterations: 1,
    metadata,
    now,
    openNative: native,
    openWorklet: () => ({ search: () => Promise.resolve([]), release() {} }),
    searchWithFuse() {},
  };
}

describe('bench report', () => {
  test('percentiles use type 7, and 1/2/4 stay beside the hardware count', () => {
    expect(percentile([10, 20, 30, 40], 50)).toBe(25);
    expect(percentile([10, 20, 30, 40], 100)).toBe(40);
    expect(percentile([5], 95)).toBe(5);
    expect(() => percentile([], 50)).toThrow(/at least one/);
    expect(() => percentile([1, Number.NaN], 50)).toThrow(/finite/);
    expect(threadCountsForHardware(8)).toEqual([1, 2, 4, 8]);
    expect(threadCountsForHardware(4)).toEqual([1, 2, 4]);
    expect(readJsEngine({ HermesInternal: { getRuntimeProperties: () => ({ 'OSS Release Version': 'for RN 0.88' }) } })).toEqual({
      jsEngine: 'hermes',
      hermesVersion: 'for RN 0.88',
    });
    expect(readJsEngine({})).toEqual({ jsEngine: 'unknown', hermesVersion: null });
  });

  test('worklet dispatch is shorter than time-to-result, and metadata is required', async () => {
    let tick = 0;
    const report = await runBenchmark(request(() => (tick += 10) - 10));
    expect(report).toMatchObject({
      kind: 'freak-search-bench',
      percentile: 'type7',
      metadata,
      corpusSize: 2,
      hitCount: 1,
      threads: [{ threads: 1, indexBuild: { p50Ms: 10, p95Ms: 10 }, search: { p50Ms: 10, p95Ms: 10 } }],
      worklet: { threads: 8, dispatch: { p50Ms: 10, p95Ms: 10 }, timeToResult: { p50Ms: 30, p95Ms: 30 } },
      fuse: { search: { p50Ms: 10, p95Ms: 10 } },
    });
    await expect(runBenchmark({ ...request(() => 0), metadata: { ...metadata, buildConfiguration: '' } })).rejects.toThrow(/buildConfiguration/);
  });
});
