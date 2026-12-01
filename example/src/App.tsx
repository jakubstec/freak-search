import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { createNativeIndex } from 'react-native-freak-search';

const IDS = ['1', '2', '3', '4', '5'];
const NAMES = ['John Smith', 'Jon Snow', 'Johannes Berg', 'José García', 'Smith & Co'];
const EMAILS = ['john@x.com', 'js@night.org', 'hannes@x.com', 'jose@x.com', 'office@smith.com'];

export default function App() {
  const hits = useMemo(() => {
    const index = createNativeIndex();
    index.setDocuments(IDS, [NAMES, EMAILS], [1, 0.5]);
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
