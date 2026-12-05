import type { BenchReport } from 'react-native-freak-search';

export interface BenchRow {
  readonly id: string;
  readonly label: string;
  readonly p50Ms: number;
  readonly p95Ms: number;
}

function threadLabel(count: number): string {
  return `${count} ${count === 1 ? 'thread' : 'threads'}`;
}

export function benchRows(report: BenchReport): BenchRow[] {
  const rows: BenchRow[] = [];
  for (const entry of report.threads) {
    const label = threadLabel(entry.threads);
    rows.push({
      id: `build-${entry.threads}`,
      label: `Index build, ${label}`,
      p50Ms: entry.indexBuild.p50Ms,
      p95Ms: entry.indexBuild.p95Ms,
    });
    rows.push({
      id: `search-${entry.threads}`,
      label: `Search, ${label}`,
      p50Ms: entry.search.p50Ms,
      p95Ms: entry.search.p95Ms,
    });
  }
  const pool = threadLabel(report.worklet.threads);
  rows.push({
    id: 'worklet-dispatch',
    label: `Worklet dispatch, ${pool}`,
    p50Ms: report.worklet.dispatch.p50Ms,
    p95Ms: report.worklet.dispatch.p95Ms,
  });
  rows.push({
    id: 'worklet-result',
    label: 'Worklet time to result',
    p50Ms: report.worklet.timeToResult.p50Ms,
    p95Ms: report.worklet.timeToResult.p95Ms,
  });
  rows.push({
    id: 'fuse-search',
    label: 'fuse.js search',
    p50Ms: report.fuse.search.p50Ms,
    p95Ms: report.fuse.search.p95Ms,
  });
  return rows;
}

export function formatMs(ms: number): string {
  return `${ms.toFixed(2)} ms`;
}
