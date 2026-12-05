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

function metadata(): BenchMetadata {
  const native = createNativeIndex();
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

async function publish(json: string): Promise<string> {
  const scriptURL = (NativeModules as { SourceCode?: { scriptURL?: string } }).SourceCode?.scriptURL;
  if (typeof scriptURL !== 'string' || !scriptURL.startsWith('http')) {
    throw new Error('benchmark file publish needs a Metro http script URL');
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
  const report = await runBenchmark({
    documents: CONTACTS,
    options: INDEX_OPTIONS,
    query: QUERY,
    limit: LIMIT,
    threadCounts: threadCountsForHardware(createNativeIndex().threadCount()),
    buildIterations: 5,
    searchIterations: 21,
    metadata: metadata(),
    now: () => (globalThis as unknown as { performance: { now(): number } }).performance.now(),
    openNative: () => createNativeIndex(),
    openWorklet: () => createSearchRuntime(),
    searchWithFuse: () => {
      fuse.search(QUERY, { limit: LIMIT });
    },
  });
  const file = await publish(JSON.stringify(report));
  console.log(`freak-search bench wrote ${file}`);
  return { report, file };
}
