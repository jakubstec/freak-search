import { describe, expect, test } from '@jest/globals';

import { parseKeys, projectDocuments } from '../projection';

describe('document projection', () => {
  test('compiles key paths and reads all ids before reading fields in column order', () => {
    const reads: string[] = [];
    const documents = ['first', 'second'].map((id) => ({
      id,
      get profile() {
        reads.push(`${id}.profile`);
        return {
          get name() {
            reads.push(`${id}.name`);
            return id;
          },
          get count() {
            reads.push(`${id}.count`);
            return -0;
          },
        };
      },
    }));
    const keys = parseKeys(['profile.name', { name: 'profile.count', weight: 0.5 }]);
    expect(keys).toEqual([
      { name: 'profile.name', parts: ['profile', 'name'], weight: 1 },
      { name: 'profile.count', parts: ['profile', 'count'], weight: 0.5 },
    ]);
    const projection = projectDocuments(documents, (document) => {
      reads.push(`${document.id}.id`);
      return document.id;
    }, keys);
    expect(projection).toEqual({ ids: ['first', 'second'], fields: [['first', 'second'], ['-0', '-0']] });
    expect(reads).toEqual([
      'first.id', 'second.id',
      'first.profile', 'first.name', 'second.profile', 'second.name',
      'first.profile', 'first.count', 'second.profile', 'second.count',
    ]);
  });

  test('preserves scalars and fills missing or inaccessible fields with empty strings', () => {
    const docs = [
      { profile: { value: 12345678901234567890n } },
      { profile: { value: false } },
      { profile: { value: 23 } },
      { profile: { value: null } },
      { profile: {} },
      { profile: 'no nested properties' },
      {},
    ];
    expect(projectDocuments(docs, () => 'id', parseKeys(['profile.value'])).fields).toEqual([
      ['12345678901234567890', 'false', '23', '', '', '', ''],
    ]);
  });

  test.each([{ profile: [] }, { profile: { value: [] } }])('reports the full path for arrays', (document) => {
    expect(() => projectDocuments([document], () => 'id', parseKeys(['profile.value'])))
      .toThrow("key 'profile.value' points at an array");
  });

  test('checks every id before calling a field getter', () => {
    const first = {
      id: 'first',
      get field(): string {
        throw new Error('field read');
      },
    };
    const documents = [first, { id: 2 as unknown as string, field: 'second' }];
    expect(() => projectDocuments(documents, (document) => document.id, parseKeys(['field'])))
      .toThrow('getId must return a string (document 1)');
  });
});
