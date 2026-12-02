import { describe, expect, jest, test } from '@jest/globals';

import type { ColumnarIndex } from '../createIndex';
import { createSearchRuntime } from '../workletRuntime';

const mockCalls: Array<{ runtime: { name: string }; resolve: (value: unknown) => void }> = [];

jest.mock('react-native-worklets', () => ({
  createWorkletRuntime(config: { name: string }) {
    return { name: config.name };
  },
  runOnRuntimeAsync(runtime: { name: string }) {
    return new Promise((resolve) => {
      mockCalls.push({ runtime, resolve });
    });
  },
}));

const index = {
  setDocuments() {},
  search() {
    return [];
  },
} as ColumnarIndex;

describe('createSearchRuntime', () => {
  test('release keeps an in-flight search runnable and then refuses new ones', async () => {
    mockCalls.length = 0;
    const runtime = createSearchRuntime();
    const pending = runtime.search(index, 'jhon', {});
    runtime.release();

    const scheduled = mockCalls[0];
    expect(scheduled?.runtime).toEqual({ name: 'freak-search' });
    scheduled?.resolve([{ id: '1', score: 0, matches: [] }]);
    await expect(pending).resolves.toEqual([{ id: '1', score: 0, matches: [] }]);

    await expect(runtime.search(index, 'j', {})).resolves.toEqual([]);
    expect(mockCalls).toHaveLength(1);
  });
});
