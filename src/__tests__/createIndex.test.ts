import { describe, expect, test } from '@jest/globals';

import { createIndexWith, type ColumnarIndex } from '../createIndex';
import type { FreakSearchHit, FreakSearchOptions } from '../FreakIndex.nitro';

const contacts = [
  { id: '1', name: 'John Smith', email: 'john@x.com' },
  { id: '2', name: 'Jon Snow', email: 'js@night.org', address: { city: 'Winterfell' } },
  { id: '3', name: 'Johannes Berg', email: 'hannes@x.com' },
  { id: '4', name: 'José García' },
  { id: '5', name: 'Smith & Co', email: 'office@smith.com' },
];

const keys = ['name', { name: 'email', weight: 0.5 }, { name: 'address.city', weight: 0.25 }] as const;

function options() {
  return { getId: (contact: (typeof contacts)[number]) => contact.id, keys };
}

class FakeIndex implements ColumnarIndex {
  readonly documents: Array<{ ids: string[]; fields: string[][]; weights: number[] }> = [];
  readonly searches: Array<{ query: string; options: FreakSearchOptions }> = [];
  hits: FreakSearchHit[] = [];

  setDocuments(ids: string[], fields: string[][], weights: number[]): void {
    this.documents.push({
      ids: [...ids],
      fields: fields.map((column) => [...column]),
      weights: [...weights],
    });
  }

  search(query: string, searchOptions: FreakSearchOptions): FreakSearchHit[] {
    this.searches.push({ query, options: { ...searchOptions } });
    return this.hits;
  }
}

describe('createIndexWith', () => {
  test('flattens dotted paths, missing fields, and raw key weights', () => {
    const fake = new FakeIndex();
    createIndexWith(fake, contacts, options());

    expect(fake.documents).toEqual([
      {
        ids: ['1', '2', '3', '4', '5'],
        fields: [
          ['John Smith', 'Jon Snow', 'Johannes Berg', 'José García', 'Smith & Co'],
          ['john@x.com', 'js@night.org', 'hannes@x.com', '', 'office@smith.com'],
          ['', 'Winterfell', '', '', ''],
        ],
        weights: [1, 0.5, 0.25],
      },
    ]);
  });

  test('stringifies numbers and treats null as a missing field', () => {
    const fake = new FakeIndex();
    const docs = [
      { id: '1', age: 4, note: null },
      { id: '2', note: false },
    ];
    createIndexWith(fake, docs, {
      getId: (doc) => doc.id,
      keys: ['age', 'note'],
    });

    expect(fake.documents[0]?.fields).toEqual([
      ['4', ''],
      ['', 'false'],
    ]);
  });

  test('maps column indexes back to key paths and forwards search options', () => {
    const fake = new FakeIndex();
    fake.hits = [
      {
        id: '2',
        score: 0.412939,
        matches: [
          { key: '0', indices: [{ start: 0, end: 2 }] },
          { key: '2', indices: [{ start: 0, end: 9 }] },
        ],
      },
    ];
    const index = createIndexWith(fake, contacts, options());

    expect(index.search('jhon', { limit: 20, maxScore: 0.5 })).toEqual([
      {
        id: '2',
        score: 0.412939,
        matches: [
          { key: 'name', indices: [[0, 2]] },
          { key: 'address.city', indices: [[0, 9]] },
        ],
      },
    ]);
    expect(fake.searches).toEqual([{ query: 'jhon', options: { limit: 20, maxScore: 0.5 } }]);
    expect(index.search('')).toEqual([
      {
        id: '2',
        score: 0.412939,
        matches: [
          { key: 'name', indices: [[0, 2]] },
          { key: 'address.city', indices: [[0, 9]] },
        ],
      },
    ]);
    expect(fake.searches[1]?.options).toEqual({});
  });

  test('setDocuments replaces the columns', () => {
    const fake = new FakeIndex();
    const index = createIndexWith(fake, contacts, options());
    index.setDocuments([]);

    expect(fake.documents[1]).toEqual({
      ids: [],
      fields: [[], [], []],
      weights: [1, 0.5, 0.25],
    });
  });

  test('ready is already resolved on the native path', async () => {
    const index = createIndexWith(new FakeIndex(), contacts, options());
    await expect(index.ready).resolves.toBeUndefined();
    expect(index.isReady()).toBe(true);
  });

  test('accepts matcher options only when they are the native defaults', () => {
    const fake = new FakeIndex();
    expect(() =>
      createIndexWith(fake, contacts, { ...options(), threshold: 0.6, ignoreDiacritics: true, includeMatches: true }),
    ).not.toThrow();
    expect(fake.documents).toHaveLength(1);
  });

  test.each([
    ['threshold', 0.4],
    ['includeMatches', false],
    ['ignoreDiacritics', false],
    ['ignoreLocation', false],
    ['isCaseSensitive', true],
    ['minMatchCharLength', 2],
  ] as const)('rejects non-default %s', (name, value) => {
    const fake = new FakeIndex();
    expect(() => createIndexWith(fake, contacts, { ...options(), [name]: value })).toThrow(new RegExp(name));
    expect(fake.documents).toHaveLength(0);
  });

  test('rejects weights, duplicate keys, and array values before calling the bridge', () => {
    const fake = new FakeIndex();
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: [] })).toThrow(/at least one/);
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: ['name', 'name'] })).toThrow(/duplicate/);
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: [{ name: 'email', weight: 0 }] })).toThrow(
      /greater than 0/,
    );
    expect(() =>
      createIndexWith(fake, [{ id: '1', tags: ['a'] }], {
        getId: (doc) => doc.id,
        keys: ['tags'],
      }),
    ).toThrow(/array/);
    expect(fake.documents).toHaveLength(0);
  });
});
