import { Pressable, StyleSheet, Text } from 'react-native';

export function BenchButton({ running, onPress }: { readonly running: boolean; readonly onPress: () => void }) {
  return (
    <Pressable
      testID="bench-run"
      accessibilityRole="button"
      disabled={running}
      onPress={onPress}
      style={running ? [styles.button, styles.disabled] : styles.button}
    >
      <Text style={styles.label}>{running ? 'Running…' : 'Run benchmark'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: { backgroundColor: '#111', borderRadius: 8, paddingVertical: 12, alignItems: 'center' },
  disabled: { opacity: 0.5 },
  label: { color: '#fff', fontSize: 16 },
});
