import { describe, expect, test } from '@jest/globals';

import { createIndexWith, type ColumnarIndex } from '../createIndex';
import type { FreakIndexOptions, FreakSearchHit, FreakSearchOptions } from '../FreakIndex.nitro';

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
  readonly configurations: FreakIndexOptions[] = [];
  readonly documents: Array<{ ids: string[]; fields: string[][]; weights: number[] }> = [];
  readonly searches: Array<{ query: string; options: FreakSearchOptions }> = [];
  hits: FreakSearchHit[] = [];

  configure(configuration: FreakIndexOptions): void {
    this.configurations.push({ ...configuration });
  }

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

  test('stringifies numbers, booleans, and bigint, and treats null as a missing field', () => {
    const fake = new FakeIndex();
    const docs = [
      { id: '1', age: 4, note: null, flag: true, zero: -0, count: 1n },
      { id: '2', note: false },
    ];
    createIndexWith(fake, docs, {
      getId: (doc) => doc.id,
      keys: ['age', 'note', 'flag', 'zero', 'count'],
    });

    expect(fake.documents[0]?.fields).toEqual([
      ['4', ''],
      ['', 'false'],
      ['true', ''],
      ['-0', ''],
      ['1', ''],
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

  test('sets the package defaults, including for explicitly undefined options', () => {
    const fake = new FakeIndex();
    createIndexWith(fake, contacts, { ...options(), threshold: undefined, includeMatches: undefined });
    expect(fake.configurations).toEqual([{
      threshold: 0.6,
      ignoreDiacritics: true,
      ignoreLocation: true,
      isCaseSensitive: false,
      includeMatches: true,
      minMatchCharLength: 1,
      queryMode: 'whole',
    }]);
  });

  test('configures the native handle once for both the original and replaced documents', () => {
    const fake = new FakeIndex();
    const configuration = {
      threshold: 0,
      ignoreDiacritics: false,
      ignoreLocation: false,
      isCaseSensitive: true,
      includeMatches: false,
      minMatchCharLength: 0xFFFFFFFF,
      queryMode: 'allTerms',
    } as const;
    const index = createIndexWith(fake, contacts, { ...options(), ...configuration });
    index.setDocuments(contacts.slice(2));
    index.search('José García');

    expect(fake.configurations).toEqual([configuration]);
    expect(fake.documents[1]?.ids).toEqual(['3', '4', '5']);
    expect(fake.searches).toEqual([{ query: 'José García', options: {} }]);
  });

  test.each([
    ['threshold', Number.NaN],
    ['threshold', Infinity],
    ['threshold', -0.01],
    ['threshold', 1.01],
    ['threshold', '0.2'],
    ['threshold', null],
    ['includeMatches', 1],
    ['ignoreDiacritics', null],
    ['ignoreLocation', 'false'],
    ['isCaseSensitive', 0],
    ['minMatchCharLength', 0],
    ['minMatchCharLength', 1.5],
    ['minMatchCharLength', 2 ** 32],
    ['minMatchCharLength', '2'],
    ['queryMode', 'tokens'],
    ['queryMode', null],
  ] as const)('rejects invalid %s before reading documents (%s)', (name, value) => {
    const fake = new FakeIndex();
    const getId = () => { throw new Error('document accessed'); };
    expect(() => createIndexWith(fake, contacts, { ...options(), getId, [name]: value })).toThrow(new RegExp(name));
    expect(fake.configurations).toHaveLength(0);
    expect(fake.documents).toHaveLength(0);
  });

  test('rejects weights, duplicate keys, and array values before calling the bridge', () => {
    const fake = new FakeIndex();
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: [] })).toThrow(/at least one/);
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: ['name', 'name'] })).toThrow(/duplicate/);
    expect(() =>
      createIndexWith(fake, contacts, { getId: options().getId, keys: ['email', { name: 'email', weight: 0.5 }] }),
    ).toThrow(/duplicate/);
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: [{ name: 'email', weight: 0 }] })).toThrow(
      /greater than 0/,
    );
    expect(() =>
      createIndexWith(fake, [{ id: '1', tags: ['a'] }], {
        getId: (doc) => doc.id,
        keys: ['tags'],
      }),
    ).toThrow(/array/);
    expect(() =>
      createIndexWith(fake, [{ id: '1', address: ['Winterfell'] }], {
        getId: (doc) => doc.id,
        keys: ['address.city'],
      }),
    ).toThrow(/array/);
    expect(() =>
      createIndexWith(fake, [{ id: '1', name: { first: 'José' } }], {
        getId: (doc) => doc.id,
        keys: ['name'],
      }),
    ).toThrow(/must be a string/);
    expect(fake.documents).toHaveLength(0);
  });

  test('an object key with no weight uses 1', () => {
    const fake = new FakeIndex();
    createIndexWith(fake, contacts, { getId: options().getId, keys: [{ name: 'name' }] });
    expect(fake.documents[0]?.weights).toEqual([1]);
  });

  test.each([null, Number.NaN, Number.POSITIVE_INFINITY])('rejects weight %s before calling the bridge', (weight) => {
    const fake = new FakeIndex();
    expect(() =>
      createIndexWith(fake, contacts, {
        getId: options().getId,
        keys: [{ name: 'email', weight: weight as never }],
      }),
    ).toThrow(/greater than 0/);
    expect(fake.documents).toHaveLength(0);
  });

  test.each(['', '.', 'a.', '.b', 'a..b'])('rejects empty key path %j before calling the bridge', (name) => {
    const fake = new FakeIndex();
    expect(() => createIndexWith(fake, contacts, { getId: options().getId, keys: [name] })).toThrow(/non-empty path/);
    expect(fake.documents).toHaveLength(0);
  });

  test.each([1, null])('rejects non-string id %s before calling the bridge', (id) => {
    const fake = new FakeIndex();
    expect(() =>
      createIndexWith(
        fake,
        [
          { id: 'ok', name: 'A' },
          { id, name: 'B' },
        ],
        { getId: (doc) => doc.id as string, keys: ['name'] },
      ),
    ).toThrow(/document 1/);
    expect(fake.documents).toHaveLength(0);
  });

  test.each(['', '01', '1.5', '-1', '3', 'name'])('rejects native match key %j', (key) => {
    const fake = new FakeIndex();
    fake.hits = [{ id: '1', score: 0, matches: [{ key, indices: [{ start: 0, end: 0 }] }] }];
    const index = createIndexWith(fake, contacts, options());
    expect(() => index.search('x')).toThrow(/not a column index/);
  });

  test('a failed setDocuments does not replace the previous columns', () => {
    const fake = new FakeIndex();
    const docs: Array<{ id: string; tags: string | string[] }> = [{ id: '1', tags: 'a' }];
    const index = createIndexWith(fake, docs, {
      getId: (doc) => doc.id,
      keys: ['tags'],
    });
    expect(() => index.setDocuments([{ id: '2', tags: ['b'] }])).toThrow(/array/);
    expect(fake.documents).toEqual([
      {
        ids: ['1'],
        fields: [['a']],
        weights: [1],
      },
    ]);
  });
});
