export interface SampleSummary {
  readonly count: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly samplesMs: readonly number[];
}

// Hyndman-Fan type 7: the same linear rank used by numpy's default percentile.
export function percentile(samples: readonly number[], p: number): number {
  if (!Number.isFinite(p) || p < 0 || p > 100) throw new Error('percentile must be between 0 and 100');
  if (samples.length === 0) throw new Error('percentile needs at least one sample');
  for (const sample of samples) {
    if (!Number.isFinite(sample)) throw new Error('percentile samples must be finite');
  }
  const sorted = [...samples].sort((left, right) => left - right);
  const rank = ((sorted.length - 1) * p) / 100;
  const lower = sorted[Math.floor(rank)];
  const upper = sorted[Math.ceil(rank)];
  if (lower === undefined || upper === undefined) throw new Error('percentile rank is out of range');
  if (lower === upper) return lower;
  return lower + (upper - lower) * (rank - Math.floor(rank));
}

export function summarize(samples: readonly number[]): SampleSummary {
  return { count: samples.length, p50Ms: percentile(samples, 50), p95Ms: percentile(samples, 95), samplesMs: samples };
}

export function measure(iterations: number, now: () => number, run: () => void): number[] {
  const samples: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const start = now();
    run();
    samples.push(now() - start);
  }
  return samples;
}

// Always 1, 2 and 4, then the pool the device built when that count is different.
export function threadCountsForHardware(hardwareThreads: number): number[] {
  if (!Number.isInteger(hardwareThreads) || hardwareThreads < 1) {
    throw new Error('hardware thread count must be an integer >= 1');
  }
  const counts: number[] = [];
  for (const count of [1, 2, 4, hardwareThreads]) {
    if (!counts.includes(count)) counts.push(count);
  }
  return counts;
}

export interface JsEngineGlobals {
  HermesInternal?: { getRuntimeProperties?: () => Record<string, string> };
}

export function readJsEngine(globals: JsEngineGlobals): { jsEngine: string; hermesVersion: string | null } {
  const version = globals.HermesInternal?.getRuntimeProperties?.()?.['OSS Release Version'];
  if (typeof version === 'string' && version.length > 0) return { jsEngine: 'hermes', hermesVersion: version };
  if (globals.HermesInternal != null) return { jsEngine: 'hermes', hermesVersion: null };
  return { jsEngine: 'unknown', hermesVersion: null };
}
