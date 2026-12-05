import { describe, expect, test } from '@jest/globals';

import { benchRows, formatMs } from '../../example/src/bench/rows';
import type { BenchReport } from '../bench/runBenchmark';

const summary = { count: 1, p50Ms: 1.25, p95Ms: 2.5, samplesMs: [1.25] };

function report(): BenchReport {
  return {
    kind: 'freak-search-bench',
    percentile: 'type7',
    metadata: {
      deviceModel: 'iPhone15,2',
      osVersion: '18.0',
      platform: 'ios',
      dev: false,
      buildConfiguration: 'Release',
      hermesVersion: '0.12.0',
      jsEngine: 'hermes',
    },
    corpusSize: 5,
    query: 'jhon',
    limit: 20,
    hitCount: 2,
    threads: [
      { threads: 1, indexBuild: summary, search: { ...summary, p50Ms: 3, p95Ms: 4 } },
      { threads: 4, indexBuild: summary, search: summary },
    ],
    worklet: {
      threads: 4,
      dispatch: { ...summary, p50Ms: 0.04, p95Ms: 0.1 },
      timeToResult: { ...summary, p50Ms: 12, p95Ms: 15 },
    },
    fuse: { search: { ...summary, p50Ms: 100, p95Ms: 120 } },
  };
}

describe('bench screen rows', () => {
  test('keeps build and search per thread count, then the worklet and fuse.js', () => {
    const rows = benchRows(report());
    expect(rows.map((row) => [row.id, row.label, formatMs(row.p50Ms), formatMs(row.p95Ms)])).toEqual([
      ['build-1', 'Index build, 1 thread', '1.25 ms', '2.50 ms'],
      ['search-1', 'Search, 1 thread', '3.00 ms', '4.00 ms'],
      ['build-4', 'Index build, 4 threads', '1.25 ms', '2.50 ms'],
      ['search-4', 'Search, 4 threads', '1.25 ms', '2.50 ms'],
      ['worklet-dispatch', 'Worklet dispatch, 4 threads', '0.04 ms', '0.10 ms'],
      ['worklet-result', 'Worklet time to result', '12.00 ms', '15.00 ms'],
      ['fuse-search', 'fuse.js search', '100.00 ms', '120.00 ms'],
    ]);
    expect(formatMs(1.25)).toBe('1.25 ms');
    expect(formatMs(3)).toBe('3.00 ms');
  });
});
