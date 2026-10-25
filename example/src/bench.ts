export type Timing = { p50: number; p95: number }

export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  const rank = (p / 100) * (sorted.length - 1)
  const lo = Math.floor(rank)
  const hi = Math.ceil(rank)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo)
}

export function benchTimings(run: () => void, iterations: number): number[] {
  const samples: number[] = []
  for (let i = 0; i < iterations; i++) {
    const t0 = global.performance.now()
    run()
    samples.push(global.performance.now() - t0)
  }
  samples.sort((a, b) => a - b)
  return samples
}

export function toTiming(samples: number[]): Timing {
  return {
    p50: percentile(samples, 50),
    p95: percentile(samples, 95),
  }
}

export function bench(run: () => void, iterations: number): Timing {
  return toTiming(benchTimings(run, iterations))
}

/** Same as `bench`, but yields to the JS thread between iterations so the UI can paint. */
export async function benchYielding(run: () => void, iterations: number): Promise<Timing> {
  const samples: number[] = []
  for (let i = 0; i < iterations; i++) {
    const t0 = global.performance.now()
    run()
    samples.push(global.performance.now() - t0)
    await new Promise<void>((r) => setTimeout(r, 0))
  }
  samples.sort((a, b) => a - b)
  return toTiming(samples)
}

export function fmtMs(ms: number): string {
  if (ms >= 100) return ms.toFixed(0)
  if (ms >= 10) return ms.toFixed(1)
  return ms.toFixed(2)
}
