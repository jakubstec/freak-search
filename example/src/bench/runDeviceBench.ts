import { NativeModules, Platform } from 'react-native';
import { createNativeIndex, readJsEngine, runBenchmark, threadCountsForHardware, type BenchMetadata, type BenchReport } from 'react-native-freak-search';

import { createWebIndex } from '../../../src/webIndex';
import { createSearchRuntime } from '../../../src/workletRuntime';
import { CONTACTS, INDEX_OPTIONS } from '../contacts';

export interface DeviceBenchResult {
  readonly report: BenchReport;
  readonly file: string;
}

const QUERY = 'jhon';
const LIMIT = 20;

function metadata(native: ReturnType<typeof createNativeIndex>): BenchMetadata {
  const engine = readJsEngine(globalThis as { HermesInternal?: { getRuntimeProperties?: () => Record<string, string> } });
  const release = (Platform.constants as { Release?: string }).Release;
  const osVersion = Platform.OS === 'android' && typeof release === 'string' && release.length > 0 ? release : String(Platform.Version);
  return {
    deviceModel: native.deviceModel(),
    osVersion,
    platform: Platform.OS,
    dev: __DEV__,
    buildConfiguration: native.buildConfiguration(),
    hermesVersion: engine.hermesVersion,
    jsEngine: engine.jsEngine,
  };
}

async function publish(json: string): Promise<string | null> {
  const scriptURL = (NativeModules as { SourceCode?: { scriptURL?: string } }).SourceCode?.scriptURL;
  if (typeof scriptURL !== 'string' || !scriptURL.startsWith('http')) {
    return null;
  }
  const response = await fetch(`${new URL(scriptURL).origin}/freak-bench`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: json,
  });
  if (!response.ok) throw new Error(`benchmark file publish failed (${response.status})`);
  return response.text();
}

export async function runDeviceBench(): Promise<DeviceBenchResult> {
  const fuse = createWebIndex(CONTACTS, INDEX_OPTIONS);
  const probe = createNativeIndex();
  let device: BenchMetadata;
  let threadCounts: number[];
  try {
    device = metadata(probe);
    threadCounts = threadCountsForHardware(probe.threadCount());
  } finally {
    probe.dispose();
  }
  const report = await runBenchmark({
    documents: CONTACTS,
    options: INDEX_OPTIONS,
    query: QUERY,
    limit: LIMIT,
    threadCounts,
    buildIterations: 5,
    searchIterations: 21,
    metadata: device,
    now: () => (globalThis as unknown as { performance: { now(): number } }).performance.now(),
    openNative: createNativeIndex,
    releaseNative: (index) => index.dispose(),
    openWorklet: () => createSearchRuntime(),
    searchWithFuse: () => {
      fuse.search(QUERY, { limit: LIMIT });
    },
  });
  const json = JSON.stringify(report);
  const file = await publish(json);
  if (file !== null) return { report, file };

  // iOS truncates long os_log messages. Emit small parts after the timed work.
  const partSize = 400;
  const count = Math.ceil(json.length / partSize);
  const run = Date.now();
  for (let part = 0; part < count; part += 1) {
    const data = json.slice(part * partSize, (part + 1) * partSize);
    console.log(`FREAK_BENCH_JSON ${run} ${part + 1}/${count} ${data}`);
  }
  return { report, file: `Report ${run} written to device log (${count} parts)` };
}
