import { describe, expect, it, jest } from '@jest/globals';
import Fuse from 'fuse.js';

import fixture from '../../cpp/tests/fixtures/all-terms.json';

import { searchAllTerms, type IndexedHit } from '../allTerms';
import { remapToOriginal } from '../originalRanges';
import { createWebIndex } from '../webIndex';

const fold = { isCaseSensitive: false, ignoreDiacritics: true };

describe('allTerms', () => {
  it('uses the average of full ordinary Fuse searches and intersects record positions', () => {
    const docs = ['john', 'smith', 'John Smith', 'John Smith'].map((name, recordIndex) => ({
      name, id: recordIndex < 2 ? 'same' : 'joint',
    }));
    const fuse = new Fuse(docs, {
      keys: ['name'],
      ...fold,
      threshold: 0.2,
      ignoreLocation: true,
      includeScore: true,
      includeMatches: true,
    });
    const searchWhole = jest.fn((term: string): IndexedHit[] =>
      fuse.search(term).map((hit) => ({
        id: hit.item.id,
        recordIndex: hit.refIndex,
        score: hit.score ?? 0,
        matches: (hit.matches ?? []).map((match) => ({ key: 'name', indices: match.indices })),
      })),
    );
    const perTerm = [fuse.search('john'), fuse.search('smitx')];
    const expected = perTerm.map((hits) => hits.find((hit) => hit.refIndex === 2)!.score!);
    const maxScore = (expected[0]! + expected[1]!) / 2;
    expect(perTerm.map((hits) => hits[0]!.refIndex)).toEqual([0, 1]);
    expect(expected[1]).toBeGreaterThan(maxScore);

    const full = searchAllTerms('smitx john', { maxScore }, fold, ['name'], searchWhole);
    expect(full.map(({ recordIndex, id, score }) => ({ recordIndex, id, score }))).toEqual([
      { recordIndex: 2, id: 'joint', score: maxScore },
      { recordIndex: 3, id: 'joint', score: maxScore },
    ]);
    expect(searchWhole.mock.calls).toEqual([['john'], ['smitx']]);
    expect(searchAllTerms('JOHN smitx john', { limit: 1 }, fold, ['name'], searchWhole)).toEqual(full.slice(0, 1));
  });

  it('pushes the final limit into blank or single-term searches only', () => {
    const searchWhole = jest.fn((_term: string, _limit?: number): IndexedHit[] => []);
    searchAllTerms(' John JOHN ', { limit: 1 }, fold, ['name'], searchWhole);
    searchAllTerms('  ', { limit: 2 }, fold, ['name'], searchWhole);
    searchAllTerms('john smith', { limit: 3 }, fold, ['name'], searchWhole);
    expect(searchWhole.mock.calls).toEqual([['JOHN', 1], ['  ', 2], ['john']]);
  });

  it('splits ECMAScript whitespace and coalesces ranges in original UTF-16', () => {
    const text = 'Jose\u0301Straße';
    const fuse = new Fuse([{ text }], {
      keys: ['text'], ...fold, threshold: 0, ignoreLocation: true, includeMatches: true, includeScore: true,
    });
    const searchWhole = (term: string): IndexedHit[] => fuse.search(term).map((hit) => ({
      recordIndex: hit.refIndex,
      id: 'row',
      score: hit.score ?? 0,
      matches: hit.matches?.map((match) => ({
        key: 'text',
        indices: remapToOriginal(text, match.indices, fold),
      })) ?? [],
    }));
    const withSeparators = searchAllTerms('\uFEFFSTRASSE\u00A0Jose\u0301\u2028strasse', {}, fold, ['text'], searchWhole);
    expect(withSeparators).toEqual(searchAllTerms('jose strasse', {}, fold, ['text'], searchWhole));
    expect(withSeparators[0]?.matches).toEqual([{ key: 'text', indices: [[0, 10]] }]);
    expect(searchAllTerms('strasse', {}, fold, ['text'], searchWhole)).toEqual(searchWhole('strasse'));
    expect(searchAllTerms('strasse \u0301', {}, fold, ['text'], searchWhole)).toEqual([]);
    expect(searchAllTerms('jose-strasse', {}, fold, ['text'], searchWhole)).toEqual([]);
    expect(searchAllTerms('\uFEFF\u00A0 ', { maxScore: -1 }, fold, ['text'], searchWhole))
      .toEqual([{ id: 'row', recordIndex: 0, score: 0, matches: [] }]);
  });
});

it('validates, copies and coalesces ranges for fields with identity folding offsets', () => {
  const text = 'Éléon';
  const ranges = [[0, 0], [1, 1], [1, 2], [4, 4]] as const;
  const remapped = remapToOriginal(text, ranges, fold);
  expect(remapped).toEqual([[0, 2], [4, 4]]);
  expect(remapped[1]).not.toBe(ranges[3]);
  expect(() => remapToOriginal(text, [[0, 5]], fold)).toThrow('outside the normalized field');
  expect(() => remapToOriginal(text, [[0.5, 1]], fold)).toThrow('does not land in the original field');
  expect(remapToOriginal(text, [[0, 0.9999999999999999]], fold)).toEqual([[0, 1]]);
  expect(remapToOriginal(text, [[-0, -0]], fold)).toEqual([[0, 0]]);
});

describe('limited web allTerms match ranges', () => {
  const options = {
    keys: ['detail', 'name'],
    getId: (document: { id: string }) => document.id,
    queryMode: 'allTerms' as const,
    threshold: 0,
    ignoreLocation: true,
  };

  it('coalesces matches in declaration order across identity and expanded folds', () => {
    const index = createWebIndex(
      [{ id: 'old', name: 'Jose\u0301Straße', detail: 'JOSÉSTRASSE' }],
      options,
    );
    const hits = index.search('jose strasse', { limit: 1 });
    const matches = [
      { key: 'detail', indices: [[0, 10]] },
      { key: 'name', indices: [[0, 10]] },
    ];
    expect(hits[0]?.matches).toEqual(matches);
    index.setDocuments([{ id: 'new', name: 'JoséStraße', detail: 'jose strasse' }]);
    expect(index.search('jose strasse', { limit: 1 })[0]?.matches).toEqual([
      { key: 'detail', indices: [[0, 3], [5, 11]] },
      { key: 'name', indices: [[0, 9]] },
    ]);
    expect(hits[0]?.matches).toEqual(matches);
  });

  it.each(['alpha ΟΣ', 'alpha beta ΟΣ'])('validates matches in a discarded field %s', (name) => {
    const documents = [{ id: 'keep', name: 'alpha beta' }, { id: 'drop', name }];
    const index = createWebIndex(documents, options);
    expect(() => index.search('alpha beta', { limit: 1 }))
      .toThrow('folded field does not match fuse.js on this string');

    const withoutMatches = createWebIndex(documents, { ...options, includeMatches: false });
    expect(withoutMatches.search('alpha beta', { limit: 1 }).map(({ id, matches }) => ({ id, matches })))
      .toEqual([{ id: 'keep', matches: [] }]);
  });
});

it.each(fixture.cases)('matches the shared ordinary Fuse oracle for $id', ({ options, query, searchOptions, expected }) => {
  const { documents, keys } = fixture.corpus;
  const index = createWebIndex(documents, { ...options, keys, queryMode: 'allTerms', getId: (doc) => doc.id });
  const hits = index.search(query, searchOptions);
  expect(hits.map(({ id, matches }) => ({ id, matches }))).toEqual(expected.map(({ id, matches }) => ({ id, matches })));
  hits.forEach(({ score }, rank) => expect(Math.abs(score - expected[rank]!.score)).toBeLessThanOrEqual(1e-12));
});
