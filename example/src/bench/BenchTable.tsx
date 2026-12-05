import { FlatList, StyleSheet, Text, View } from 'react-native';
import type { BenchReport } from 'react-native-freak-search';

import { benchRows, formatMs } from './rows';

export function BenchTable({ report }: { readonly report: BenchReport }) {
  return (
    <FlatList
      style={styles.list}
      data={benchRows(report)}
      keyExtractor={(row) => row.id}
      renderItem={({ item }) => (
        <View testID={`bench-row-${item.id}`} style={styles.row}>
          <Text style={styles.label}>{item.label}</Text>
          <Text style={styles.value}>{`p50 ${formatMs(item.p50Ms)}`}</Text>
          <Text style={styles.value}>{`p95 ${formatMs(item.p95Ms)}`}</Text>
        </View>
      )}
    />
  );
}

const styles = StyleSheet.create({
  list: { flex: 1, marginTop: 12 },
  row: { paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: '#ddd' },
  label: { fontSize: 16 },
  value: { marginTop: 2, color: '#444', fontSize: 14 },
});
