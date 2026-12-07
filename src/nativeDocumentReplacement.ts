import { NitroModules, type BoxedHybridObject, type NitroModulesProxy } from 'react-native-nitro-modules';

import type { ColumnarIndex, DocumentReplacementRuntime } from './createIndex';
import type { FreakIndex, FreakIndexOptions } from './FreakIndex.nitro';

interface ReplacementIndex extends FreakIndex {
  beginDocumentReplacement(recordCount: number, fieldCount: number): void;
  appendDocumentReplacement(column: number, offset: number, values: string[]): void;
  finishDocumentReplacement(weights: number[]): void;
}

function supportsReplacement(index: ColumnarIndex): boolean {
  const candidate = index as Partial<ReplacementIndex>;
  return typeof candidate.beginDocumentReplacement === 'function'
    && typeof candidate.appendDocumentReplacement === 'function'
    && typeof candidate.finishDocumentReplacement === 'function';
}

function createOnWorklet(
  boxedNitro: BoxedHybridObject<NitroModulesProxy>,
  options: FreakIndexOptions,
): BoxedHybridObject<ReplacementIndex> {
  'worklet';
  const nitro = boxedNitro.unbox();
  const index = nitro.createHybridObject<ReplacementIndex>('FreakIndex');
  try {
    index.configure(options);
    return nitro.box(index);
  } catch (error) {
    index.dispose();
    throw error;
  }
}

function yieldOnWorklet(): void {
  'worklet';
}

function finishOnWorklet(boxed: BoxedHybridObject<ReplacementIndex>, weights: number[]): void {
  'worklet';
  boxed.unbox().finishDocumentReplacement(weights);
}

function disposeOnWorklet(boxed: BoxedHybridObject<FreakIndex>): void {
  'worklet';
  boxed.unbox().dispose();
}

export function createDocumentReplacementRuntime(active: ColumnarIndex): DocumentReplacementRuntime | undefined {
  if (!supportsReplacement(active) || typeof NitroModules.box !== 'function') return undefined;
  try {
    const { createWorkletRuntime, isWorkletFunction, runOnRuntimeAsync } =
      require('react-native-worklets') as typeof import('react-native-worklets');
    if (typeof runOnRuntimeAsync !== 'function' || typeof isWorkletFunction !== 'function'
      || ![createOnWorklet, yieldOnWorklet, finishOnWorklet, disposeOnWorklet].every(isWorkletFunction)) {
      return undefined;
    }
    const boxedNitro = NitroModules.box(NitroModules);
    const worker = createWorkletRuntime({ name: 'freak-search-index-build', enableEventLoop: false });

    return {
      async createCandidate(options) {
        const boxed = await runOnRuntimeAsync(worker, createOnWorklet, boxedNitro, options);
        try {
          const index = boxed.unbox();
          return {
            index,
            begin: (records, fields) => index.beginDocumentReplacement(records, fields),
            append: (column, offset, values) => index.appendDocumentReplacement(column, offset, values),
            finish: (weights) => runOnRuntimeAsync(worker, finishOnWorklet, boxed, weights),
            async discard() {
              try {
                await runOnRuntimeAsync(worker, disposeOnWorklet, boxed);
              } catch {
                index.dispose();
              }
            },
          };
        } catch (error) {
          await runOnRuntimeAsync(worker, disposeOnWorklet, boxed);
          throw error;
        }
      },
      yieldToReactNative: () => runOnRuntimeAsync(worker, yieldOnWorklet),
      async retire(index) {
        if (index.dispose === undefined) return;
        try {
          const boxed = NitroModules.box(index as FreakIndex);
          await runOnRuntimeAsync(worker, disposeOnWorklet, boxed);
        } catch {
          index.dispose();
        }
      },
    };
  } catch {
    // The optional runtime may be missing or unavailable on this build.
    return undefined;
  }
}
