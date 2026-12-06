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
  test('remounting reuses the worker and keeps searches on the new handle enabled', async () => {
    mockCalls.length = 0;
    const first = createSearchRuntime();
    const firstResult = first.search(index, 'jo', {});
    mockCalls[0]?.resolve([]);
    await firstResult;
    first.release();
    const next = createSearchRuntime();
    const nextResult = next.search(index, 'smith', {});
    expect(mockCalls).toHaveLength(2);
    expect(mockCalls[0]?.runtime).toBe(mockCalls[1]?.runtime);
    for (const call of mockCalls) call.resolve([]);
    await Promise.all([firstResult, nextResult]);
    next.release();
  });
  test('a released worker with two pending calls stays private until both settle', async () => {
    mockCalls.length = 0;
    const first = createSearchRuntime();
    const older = first.search(index, 'jo', {});
    const newer = first.search(index, 'jon', {});
    first.release();
    mockCalls[0]?.resolve([]);
    await older;
    const second = createSearchRuntime();
    const other = second.search(index, 'snow', {});
    expect(mockCalls[2]?.runtime).not.toBe(mockCalls[1]?.runtime);
    mockCalls[1]?.resolve([]);
    mockCalls[2]?.resolve([]);
    await Promise.all([newer, other]);
    second.release();
  });
});
