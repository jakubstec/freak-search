import { useState } from 'react';
import { Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSearch } from 'react-native-freak-search';

import { INDEX_OPTIONS } from './contacts';

const contacts = [
  { id: 'john', name: 'John Smith', email: 'billing@example.org' },
  { id: 'jon', name: 'Jon Snow', email: 'north@example.org' },
  { id: 'johannes', name: 'Johannes Berg', email: 'research@example.org' },
  { id: 'jose', name: 'José García', email: 'support@example.org' },
  { id: 'smith', name: 'Smith & Co', email: 'orders@example.org' },
];
const archive = [
  { id: 'ada', name: 'Ada Smith', email: 'archive@example.org' },
  { id: 'lee', name: 'Lee Park', email: 'records@example.org' },
];

export function DirectoryScreen() {
  const [archived, setArchived] = useState(false);
  const [query, setQuery] = useState('');
  const documents = archived ? archive : contacts;
  const { results, search } = useSearch(documents, INDEX_OPTIONS);
  const updateQuery = (text: string) => {
    setQuery(text);
    search(text);
  };
  const names = new Map(documents.map(({ id, name }) => [id, name]));
  const rows = query ? results.flatMap(({ id }) => names.get(id) ?? []) : documents.map(({ name }) => name);

  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      <Text accessibilityRole="header" style={styles.title}>{archived ? 'Archive' : 'Contacts'}</Text>
      <View style={styles.actions}>
        <Button title={archived ? 'Show contacts' : 'Show archive'} onPress={() => setArchived(!archived)} />
        <Button title="Clear" onPress={() => updateQuery('')} />
      </View>
      <TextInput testID="directory-query" accessibilityLabel="Search directory" placeholder="Name or email"
        autoCapitalize="none" autoCorrect={false} value={query} onChangeText={updateQuery} style={styles.input} />
      {rows.map((name) => <Text style={styles.row} key={name}>{name}</Text>)}
      {rows.length === 0 && <Text>No contacts found</Text>}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12, paddingBottom: 24 },
  actions: { flexDirection: 'row', gap: 12 },
  title: { fontSize: 24, fontWeight: '600' },
  input: { padding: 12, fontSize: 18, borderWidth: 1, borderRadius: 8, borderColor: '#999' },
  row: { fontSize: 18 },
});
