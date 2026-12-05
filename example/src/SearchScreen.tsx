import { FlatList, StyleSheet, Text, TextInput } from 'react-native';
import { useSearch } from 'react-native-freak-search';

import { CONTACTS, INDEX_OPTIONS, contactName } from './contacts';

export function SearchScreen() {
  const { results, search } = useSearch(CONTACTS, INDEX_OPTIONS);

  return (
    <>
      <TextInput
        testID="query"
        style={styles.input}
        placeholder={`Search ${CONTACTS.length} contacts`}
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
        style={styles.list}
        data={results}
        keyboardShouldPersistTaps="handled"
        keyExtractor={(hit) => hit.id}
        renderItem={({ item }) => <Text style={styles.row}>{contactName(item.id)}</Text>}
      />
    </>
  );
}

const styles = StyleSheet.create({
  input: { fontSize: 18, borderWidth: 1, borderColor: '#ccc', borderRadius: 8, padding: 12 },
  summary: { marginVertical: 8, color: '#666' },
  list: { flex: 1 },
  row: { fontSize: 18, paddingVertical: 8 },
});
