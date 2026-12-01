import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createIndex } from 'react-native-freak-search';

const CONTACTS = [
  { id: '1', name: 'John Smith', email: 'john@x.com' },
  { id: '2', name: 'Jon Snow', email: 'js@night.org' },
  { id: '3', name: 'Johannes Berg', email: 'hannes@x.com' },
  { id: '4', name: 'José García', email: 'jose@x.com' },
  { id: '5', name: 'Smith & Co', email: 'office@smith.com' },
];

export default function App() {
  const hits = useMemo(() => {
    const index = createIndex(CONTACTS, {
      getId: (contact) => contact.id,
      keys: ['name', { name: 'email', weight: 0.5 }],
    });
    return index.search('jhon', {}).map((hit) => hit.id).join(' ');
  }, []);

  return (
    <View style={styles.container}>
      <Text testID="hit-order" style={styles.hits}>
        {hits}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  hits: { fontSize: 32 },
});
