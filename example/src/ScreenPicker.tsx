import { Pressable, StyleSheet, Text, View } from 'react-native';

export type ExampleScreen = 'search' | 'bench' | 'directory' | 'orders';

export function ScreenPicker({ screen, onChange }: { readonly screen: ExampleScreen; readonly onChange: (next: ExampleScreen) => void }) {
  return (
    <View style={styles.row}>
      <Pressable
        testID="screen-search"
        accessibilityRole="button"
        onPress={() => onChange('search')}
        style={screen === 'search' ? [styles.tab, styles.active] : styles.tab}
      >
        <Text style={screen === 'search' ? styles.activeLabel : styles.label}>Search</Text>
      </Pressable>
      <Pressable
        testID="screen-directory"
        accessibilityLabel="Contact directory"
        accessibilityRole="button"
        onPress={() => onChange('directory')}
        style={screen === 'directory' ? [styles.tab, styles.active] : styles.tab}
      >
        <Text style={screen === 'directory' ? styles.activeLabel : styles.label}>Directory</Text>
      </Pressable>
      <Pressable
        testID="screen-orders"
        accessibilityRole="button"
        onPress={() => onChange('orders')}
        style={screen === 'orders' ? [styles.tab, styles.active] : styles.tab}
      >
        <Text style={screen === 'orders' ? styles.activeLabel : styles.label}>Orders</Text>
      </Pressable>
      <Pressable
        testID="screen-bench"
        accessibilityRole="button"
        onPress={() => onChange('bench')}
        style={screen === 'bench' ? [styles.tab, styles.active] : styles.tab}
      >
        <Text style={screen === 'bench' ? styles.activeLabel : styles.label}>Bench</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  tab: { flexGrow: 1, alignItems: 'center', paddingVertical: 8, paddingHorizontal: 4, borderRadius: 8, borderWidth: 1, borderColor: '#ccc' },
  active: { backgroundColor: '#111', borderColor: '#111' },
  label: { fontSize: 16, color: '#111' },
  activeLabel: { fontSize: 16, color: '#fff' },
});
