import type { CreateIndexOptions } from 'react-native-freak-search';

const CONTACT_COUNT = 40_000;
const FIRST_NAMES = ['John', 'Jon', 'Johannes', 'Jose', 'Mary', 'Anna', 'Smith'];
const LAST_NAMES = ['Smith', 'Snow', 'Berg', 'Garcia', 'Jones', 'Brown'];

export interface Contact {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

function buildContacts(count: number): Contact[] {
  const contacts: Contact[] = [];
  for (let index = 0; index < count; index += 1) {
    const first = FIRST_NAMES[index % FIRST_NAMES.length] ?? 'John';
    const last = LAST_NAMES[index % LAST_NAMES.length] ?? 'Smith';
    contacts.push({
      id: String(index + 1),
      name: `${first} ${last}`,
      email: `${first}.${last}.${index}@x.com`.toLowerCase(),
    });
  }
  return contacts;
}

export const CONTACTS = buildContacts(CONTACT_COUNT);
const BY_ID = new Map(CONTACTS.map((contact) => [contact.id, contact]));

export const INDEX_OPTIONS: CreateIndexOptions<Contact> = {
  getId: (contact) => contact.id,
  keys: ['name', { name: 'email', weight: 0.5 }],
};

export function contactName(id: string): string {
  return BY_ID.get(id)?.name ?? id;
}
