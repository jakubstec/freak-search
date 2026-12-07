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
      { profile: { value: NaN } },
      { profile: { value: Infinity } },
      { profile: { value: -Infinity } },
      { profile: { value: null } },
      { profile: {} },
      { profile: 'no nested properties' },
      { profile: () => 'no nested properties' },
      {},
    ];
    expect(projectDocuments(docs, () => 'id', parseKeys(['profile.value'])).fields).toEqual([
      ['12345678901234567890', 'false', '23', 'NaN', 'Infinity', '-Infinity', '', '', '', '', ''],
    ]);
  });

  test.each([
    { document: [] },
    { document: { profile: [] } },
    { document: { profile: { contact: [] } } },
    { document: { profile: { contact: { name: [] } } } },
  ])('reports the full path for an array at any depth: %j', ({ document }) => {
    expect(() => projectDocuments([document], () => 'id', parseKeys(['profile.contact.name'])))
      .toThrow("key 'profile.contact.name' points at an array; this index stores one string per key");
  });

  test('reads inherited and proxied properties in path and column order', () => {
    const reads: string[] = [];
    const contact = new Proxy({ email: 'john@example.test' }, {
      get(target, property, receiver) {
        reads.push(`contact.${String(property)}`);
        return Reflect.get(target, property, receiver);
      },
    });
    const profile = Object.create({
      get name() {
        reads.push('profile.name');
        return 'John Smith';
      },
      get contact() {
        reads.push('profile.contact');
        return contact;
      },
    });
    const document = new Proxy({ id: 'john', alias: 'John', profile }, {
      get(target, property, receiver) {
        reads.push(`document.${String(property)}`);
        return Reflect.get(target, property, receiver);
      },
    });

    expect(projectDocuments([document], (entry) => entry.id, parseKeys([
      'alias', 'profile.name', 'profile.contact.email',
    ]))).toEqual({ ids: ['john'], fields: [['John'], ['John Smith'], ['john@example.test']] });
    expect(reads).toEqual([
      'document.id', 'document.alias',
      'document.profile', 'profile.name',
      'document.profile', 'profile.contact', 'contact.email',
    ]);
  });

  test('each pass observes document mutations and preserves absent positions', () => {
    const reads: string[] = [];
    type Document = { id: string; name: string; profile: { name: string } };
    const makeDocument = (id: string): Document => ({
      id,
      get name() {
        reads.push(`${id}.name`);
        if (id === 'first') documents.length = 3;
        return id;
      },
      get profile() {
        reads.push(`${id}.profile`);
        return { name: id };
      },
    });
    const documents = new Array<Document>(4);
    documents[0] = makeDocument('first');
    documents[1] = makeDocument('removed');
    documents[3] = makeDocument('fourth');
    const prototype = Object.create(Array.prototype);
    Object.defineProperty(prototype, 2, { value: makeDocument('inherited') });
    Object.setPrototypeOf(documents, prototype);

    const projected = projectDocuments(documents, (document) => {
      reads.push(`${document.id}.id`);
      if (document.id === 'first') {
        delete documents[1];
        documents[4] = makeDocument('appended');
      }
      return document.id;
    }, parseKeys(['name', 'profile.name']));

    expect(reads).toEqual([
      'first.id', 'inherited.id', 'fourth.id',
      'first.name', 'inherited.name',
      'first.profile', 'inherited.profile',
    ]);
    expect(projected.ids).toStrictEqual(['first', , 'inherited', 'fourth']);
    expect(projected.fields).toStrictEqual([
      Object.assign(new Array<string>(5), { 0: 'first', 2: 'inherited' }),
      ['first', , 'inherited'],
    ]);
  });

  test('propagates the original getter error and stops reading fields', () => {
    const failure = new Error('getter failed');
    const reads: string[] = [];
    const document = {
      profile: {
        contact: {
          get email(): string {
            reads.push('email');
            throw failure;
          },
        },
        get name(): string {
          reads.push('name');
          return 'John Smith';
        },
      },
    };

    let thrown: unknown;
    try {
      projectDocuments([document], () => 'john', parseKeys(['profile.contact.email', 'profile.name']));
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBe(failure);
    expect(reads).toEqual(['email']);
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
