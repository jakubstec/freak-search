import { beforeEach, describe, expect, jest, test } from '@jest/globals';

import type { CreateIndexOptions, SearchIndex, UpdatableSearchIndex } from '../createIndex';
import type { FreakIndexOptions, FreakSearchHit } from '../FreakIndex.nitro';
import { createIndex } from '../index';

interface Document {
  readonly id: string;
  readonly name: string;
  readonly address?: { readonly city: string };
}

const original = { id: 'john', name: 'John Smith' };
const replacement = { id: 'jon', name: 'Jon Snow' };
const latest = { id: 'jose', name: 'José García', address: { city: 'Málaga' } };
const options: CreateIndexOptions<Document> = {
  getId: (document) => document.id,
  keys: ['name', { name: 'address.city', weight: 0.4 }],
  queryMode: 'allTerms',
};

class MockNativeIndex {
  ids: string[] = [];
  fields: string[][] = [];
  weights: number[] = [];
  configuration: FreakIndexOptions | undefined;
  disposed = false;
  chunks: Array<[number, number, number]> = [];
  private staged: string[][] = [];

  constructor() {
    if (!mockBridgeAvailable) Object.defineProperty(this, 'appendDocumentReplacement', { value: undefined });
    mockIndexes.push(this);
  }

  configure(configuration: FreakIndexOptions): void {
    this.configuration = configuration;
  }

  setDocuments(ids: string[], fields: string[][], weights: number[]): void {
    this.ids = ids;
    this.fields = fields;
    this.weights = weights;
  }

  search(): FreakSearchHit[] {
    if (this.disposed) throw new Error('disposed handle');
    return this.ids.map((id, row) => ({
      id,
      score: row / 100,
      matches: this.fields.flatMap((column, i) => {
        const value = column[row];
        return value ? [{ key: String(i), indices: [{ start: 0, end: value.length - 1 }] }] : [];
      }),
    }));
  }

  beginDocumentReplacement(_recordCount: number, fieldCount: number): void {
    if (mockFail === 'begin') throw new Error('begin');
    this.staged = Array.from({ length: fieldCount + 1 }, () => []);
  }

  appendDocumentReplacement(column: number, offset: number, values: string[]): void {
    if (mockFail === 'append') throw new Error('append');
    this.chunks.push([column, offset, values.length]);
    this.staged[column]!.push(...values);
  }

  finishDocumentReplacement(weights: number[]): void {
    if (mockFail === 'finish') throw new Error('finish');
    this.setDocuments(this.staged[0]!, this.staged.slice(1), weights);
    this.staged = [];
  }

  dispose(): void {
    this.disposed = true;
    this.staged = [];
  }
}

const mockIndexes: MockNativeIndex[] = [];
const mockFinishes: Array<() => void> = [];
const mockRuntimes: Array<{ name: string }> = [];
const mockYields: Array<() => void> = [];
let mockBridgeAvailable = true;
let mockWorkletsAvailable = true;
let mockTransformed = true;
let mockHoldYield = false;
let mockFail: string | undefined;

jest.mock('react-native-nitro-modules', () => ({
  NitroModules: {
    createHybridObject: () => new MockNativeIndex(),
    box: (object: unknown) => ({ unbox: () => object }),
  },
}));

jest.mock('react-native-worklets', () => ({
  isWorkletFunction: () => mockTransformed,
  createWorkletRuntime(config: { name: string }) {
    if (!mockWorkletsAvailable) throw new Error('runtime unavailable');
    const runtime = { name: config.name };
    mockRuntimes.push(runtime);
    return runtime;
  },
  runOnRuntimeAsync(runtime: { name: string }, callback: (...args: unknown[]) => unknown, ...args: unknown[]) {
    if (!mockRuntimes.includes(runtime)) throw new Error('unknown runtime');
    const run = () => callback(...args);
    if (callback.name === 'finishOnWorklet') {
      if (mockFail === 'enqueue') throw new Error('enqueue');
      return new Promise((resolve, reject) => {
        mockFinishes.push(() => Promise.resolve().then(run).then(resolve, reject));
      });
    }
    if (callback.name === 'yieldOnWorklet' && mockHoldYield) {
      return new Promise((resolve, reject) => {
        mockYields.push(() => Promise.resolve().then(run).then(resolve, reject));
      });
    }
    return Promise.resolve().then(run);
  },
}));

async function waitForTask(tasks: Array<() => void>): Promise<() => void> {
  for (let turn = 0; turn < 30; turn += 1) {
    const task = tasks.shift();
    if (task !== undefined) return task;
    await Promise.resolve();
  }
  throw new Error('expected a scheduled worklet');
}

beforeEach(() => {
  mockIndexes.length = 0;
  mockFinishes.length = 0;
  mockRuntimes.length = 0;
  mockYields.length = 0;
  mockBridgeAvailable = true;
  mockWorkletsAvailable = true;
  mockTransformed = true;
  mockHoldYield = false;
  mockFail = undefined;
});

describe('native setDocumentsAsync', () => {
  test('keeps the active index ready and publishes configured results equivalent to sync', async () => {
    const legacy: SearchIndex<Document> = {
      ready: Promise.resolve(),
      isReady: () => true,
      setDocuments: () => {},
      search: () => [],
    };
    const index: UpdatableSearchIndex<Document> = createIndex<Document>([original], options);
    const control = createIndex<Document>([original], options);
    control.setDocuments([latest, replacement]);
    expect(mockRuntimes).toHaveLength(0);
    const initialHandle = mockIndexes[0]!;
    const result = index.setDocumentsAsync([latest, replacement]);
    const finish = await waitForTask(mockFinishes);
    await expect(index.ready).resolves.toBeUndefined();
    expect(index.isReady()).toBe(legacy.isReady());
    expect(index.search('john').map(({ id }) => id)).toEqual(['john']);
    expect(initialHandle.disposed).toBe(false);
    finish();
    await expect(result).resolves.toBe(true);
    const candidate = mockIndexes[2]!;
    expect(candidate.configuration).toEqual(initialHandle.configuration);
    expect(candidate.weights).toEqual([1, 0.4]);
    expect(index.search('jose malaga')).toEqual(control.search('jose malaga'));
    expect(initialHandle.disposed).toBe(true);
    expect(candidate.disposed).toBe(false);

    const emptyResult = index.setDocumentsAsync([]);
    (await waitForTask(mockFinishes))();
    await expect(emptyResult).resolves.toBe(true);
    expect(mockIndexes[3]?.chunks).toEqual([]);
    expect(index.search('john')).toEqual([]);
    expect(mockRuntimes).toHaveLength(1);
  });

  test.each(['legacy bridge', 'missing Worklets runtime', 'missing Worklets transform'])('projects once in the %s fallback', async (environment) => {
    mockBridgeAvailable = environment !== 'legacy bridge';
    mockWorkletsAvailable = environment !== 'missing Worklets runtime';
    mockTransformed = environment !== 'missing Worklets transform';
    const reads: string[] = [];
    const index = createIndex<Document>([original], {
      ...options,
      getId(document) {
        reads.push(`id ${document.id}`);
        return document.id;
      },
    });
    reads.length = 0;
    const result = index.setDocumentsAsync([{
      id: replacement.id,
      get name() {
        reads.push('name');
        return replacement.name;
      },
      address: {
        get city() {
          reads.push('city');
          return 'Winterfell';
        },
      },
    }]);
    expect(index.search('john')[0]?.id).toBe('john');
    await expect(result).resolves.toBe(true);
    expect(reads).toEqual(['id jon', 'name', 'city']);
    expect(mockIndexes).toHaveLength(1);
    expect(mockRuntimes).toHaveLength(0);
    expect(index.search('jon')[0]?.id).toBe('jon');

    const bad: Document = { id: 'bad', get name(): string { throw new Error('getter failed'); } };
    await expect(index.setDocumentsAsync([bad])).rejects.toThrow('getter failed');
    expect(index.search('jon')[0]?.id).toBe('jon');
    const superseded = index.setDocumentsAsync([bad]);
    index.setDocuments([latest]);
    await expect(superseded).resolves.toBe(false);
    expect(index.search('jose')[0]?.id).toBe('jose');
  });

  test('settles displaced fallback requests on the first microtask turn', async () => {
    mockBridgeAvailable = false;
    const getId = jest.fn((document: Document) => document.id);
    const index = createIndex<Document>([original], { ...options, getId });
    const settled: boolean[] = [];
    const first = index.setDocumentsAsync([replacement]);
    void first.then((published) => { settled.push(published); });
    const second = index.setDocumentsAsync([replacement]);
    void second.then((published) => { settled.push(published); });
    index.setDocuments([latest]);
    const third = index.setDocumentsAsync([original]);
    await Promise.resolve();
    expect(settled).toEqual([false, false]);
    await expect(third).resolves.toBe(true);
    expect(getId.mock.calls.map(([{ id }]) => id)).toEqual(['john', 'jose', 'john']);
  });

  test('releases displaced pending work and discards a late finish after sync', async () => {
    const getId = jest.fn((document: Document) => document.id);
    const index = createIndex<Document>([original], { ...options, getId });
    const running = index.setDocumentsAsync([replacement]);
    const firstFinish = await waitForTask(mockFinishes);
    const pending = index.setDocumentsAsync([original]);
    const next = index.setDocumentsAsync([latest]);
    await expect(pending).resolves.toBe(false);
    expect(getId.mock.calls.map(([{ id }]) => id)).toEqual(['john', 'jon']);
    expect(mockIndexes).toHaveLength(2);
    firstFinish();
    await expect(running).resolves.toBe(false);
    expect(mockIndexes[1]?.disposed).toBe(true);
    const secondFinish = await waitForTask(mockFinishes);
    index.setDocuments([original]);
    expect(index.search('john')[0]?.id).toBe('john');
    secondFinish();
    await expect(next).resolves.toBe(false);
    expect(mockIndexes[2]?.disposed).toBe(true);
    expect(mockIndexes[0]?.disposed).toBe(false);
    expect(index.search('john')[0]?.id).toBe('john');
  });

  test('keeps a single search snapshot through a reentrant search option getter', () => {
    const index = createIndex<Document>([original], options);
    const originalHandle = mockIndexes[0]!;
    const results = index.search('john', {
      get limit() {
        index.setDocuments([replacement]);
        expect(originalHandle.disposed).toBe(false);
        expect(index.search('jon')[0]?.id).toBe('jon');
        return 1;
      },
    });
    expect(results[0]?.id).toBe('john');
    expect(originalHandle.disposed).toBe(true);
    expect(index.search('jon')[0]?.id).toBe('jon');
    expect(mockRuntimes).toHaveLength(0);
  });

  test('guards sync reentry and turns a superseded projection exception into false', async () => {
    let nested: Promise<boolean> | undefined;
    const index = createIndex<Document>([original], options);
    index.setDocuments([{
      id: 'older',
      get name() {
        index.setDocuments([replacement]);
        return 'Older';
      },
    }]);
    expect(index.search('jon')[0]?.id).toBe('jon');

    index.setDocuments([{
      id: 'older',
      get name() {
        nested = index.setDocumentsAsync([latest]);
        return 'Older';
      },
    }]);
    expect(index.search('jon')[0]?.id).toBe('jon');
    (await waitForTask(mockFinishes))();
    await expect(nested).resolves.toBe(true);
    expect(index.search('jose')[0]?.id).toBe('jose');

    const obsolete = index.setDocumentsAsync([{
      id: 'obsolete',
      get name(): string {
        index.setDocuments([replacement]);
        throw new Error('late projection error');
      },
    }]);
    await expect(obsolete).resolves.toBe(false);
    expect(index.search('jon')[0]?.id).toBe('jon');
    expect(mockIndexes.at(-1)?.disposed).toBe(true);
  });

  test('keeps getter order and stops before append when superseded during projection', async () => {
    const reads: string[] = [];
    const index = createIndex<Document>([], {
      ...options,
      getId(document) {
        reads.push(`id ${document.id}`);
        return document.id;
      },
    });
    const documents = Array.from({ length: 2050 }, (_, row) => ({
      id: String(row),
      get name() {
        reads.push(`name ${row}`);
        return 'John Smith';
      },
      address: {
        get city() {
          reads.push(`city ${row}`);
          return 'Málaga';
        },
      },
    }));
    const result = index.setDocumentsAsync(documents);
    (await waitForTask(mockFinishes))();
    await expect(result).resolves.toBe(true);
    expect(mockIndexes[1]?.chunks).toEqual([
      [0, 0, 2048], [0, 2048, 2], [1, 0, 2048], [1, 2048, 2], [2, 0, 2048], [2, 2048, 2],
    ]);
    expect(reads).toEqual(['id', 'name', 'city'].flatMap((key) => documents.map(({ id }) => `${key} ${id}`)));

    const obsolete = index.setDocumentsAsync([{
      id: 'obsolete',
      get name() {
        index.setDocuments([replacement]);
        return 'obsolete';
      },
    }]);
    await expect(obsolete).resolves.toBe(false);
    expect(mockIndexes[2]?.chunks).toEqual([[0, 0, 1]]);
    expect(index.search('jon')[0]?.id).toBe('jon');
  });

  test('calls getId unbound in both replacement paths', async () => {
    const receivers: unknown[] = [];
    const index = createIndex<Document>([], {
      ...options,
      getId(this: undefined, document: Document) {
        receivers.push(this);
        return document.id;
      },
    });
    index.setDocuments([original]);
    const result = index.setDocumentsAsync([replacement]);
    (await waitForTask(mockFinishes))();
    await expect(result).resolves.toBe(true);
    expect(receivers).toEqual([undefined, undefined]);
  });

  test('checks generation again after returning to the React Native queue', async () => {
    mockHoldYield = true;
    const clock = (globalThis as { performance?: { now(): number } }).performance!;
    let time = 0;
    const now = jest.spyOn(clock, 'now').mockImplementation(() => { time += 5; return time; });
    try {
      const index = createIndex<Document>([original], options);
      const result = index.setDocumentsAsync([replacement]);
      const resume = await waitForTask(mockYields);
      expect(mockIndexes[1]?.chunks).toEqual([[0, 0, 1]]);
      index.setDocuments([latest]);
      resume();
      await expect(result).resolves.toBe(false);
      expect(mockIndexes[1]?.chunks).toEqual([[0, 0, 1]]);
      expect(mockIndexes[1]?.disposed).toBe(true);
      expect(index.search('jose')[0]?.id).toBe('jose');
    } finally {
      now.mockRestore();
    }
  });

  test.each(['begin', 'append', 'enqueue', 'finish'])('discards a failed %s without replacing the active handle', async (failure) => {
    mockFail = failure;
    const getId = jest.fn((document: Document) => document.id);
    const index = createIndex<Document>([original], { ...options, getId });
    const result = index.setDocumentsAsync([replacement]);
    if (failure === 'finish') (await waitForTask(mockFinishes))();
    await expect(result).rejects.toThrow(failure);
    expect(index.search('john')[0]?.id).toBe('john');
    expect(mockIndexes[0]?.disposed).toBe(false);
    expect(mockIndexes[1]?.disposed).toBe(true);
    expect(getId).toHaveBeenCalledTimes(failure === 'begin' ? 1 : 2);
  });
});
