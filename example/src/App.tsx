import { useEffect } from 'react';
import { FlatList, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSearch, type CreateIndexOptions } from 'react-native-freak-search';

import { maybeRunDeviceBench } from './bench/maybeRunDeviceBench';

const CONTACT_COUNT = 40_000;
const FIRST_NAMES = ['John', 'Jon', 'Johannes', 'Jose', 'Mary', 'Anna', 'Smith'];
const LAST_NAMES = ['Smith', 'Snow', 'Berg', 'Garcia', 'Jones', 'Brown'];

interface Contact {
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

export default function App() {
  const { results, search } = useSearch(CONTACTS, INDEX_OPTIONS);

  useEffect(() => {
    void maybeRunDeviceBench();
  }, []);

  return (
    <View style={styles.container}>
      <TextInput
        testID="query"
        style={styles.input}
        placeholder={`Search ${CONTACT_COUNT} contacts`}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        onChangeText={(text) => {
          search(text, { limit: 20 });
        }}
      />
      <Text testID="hit-order" style={styles.summary}>
        {results.map((hit) => hit.id).join(' ')}
      </Text>
      <FlatList
        data={results}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(hit) => hit.id}
        renderItem={({ item }) => <Text style={styles.row}>{BY_ID.get(item.id)?.name ?? item.id}</Text>}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 64, paddingHorizontal: 16 },
  input: { fontSize: 18, borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12 },
  summary: { marginVertical: 8, color: '#666' },
  row: { fontSize: 18, paddingVertical: 8 },
});
