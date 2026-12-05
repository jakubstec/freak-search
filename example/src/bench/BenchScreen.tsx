import { useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { BenchButton } from './BenchButton';
import { BenchSummary } from './BenchSummary';
import { BenchTable } from './BenchTable';
import { runDeviceBench, type DeviceBenchResult } from './runDeviceBench';

type Phase =
  | { readonly kind: 'idle' }
  | { readonly kind: 'running' }
  | { readonly kind: 'done'; readonly result: DeviceBenchResult }
  | { readonly kind: 'error'; readonly message: string };

function afterNextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}

export function BenchScreen() {
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const running = useRef(false);

  const run = () => {
    if (running.current) return;
    running.current = true;
    setPhase({ kind: 'running' });
    void (async () => {
      await afterNextFrame();
      try {
        setPhase({ kind: 'done', result: await runDeviceBench() });
      } catch (error) {
        setPhase({ kind: 'error', message: error instanceof Error ? error.message : 'benchmark failed' });
      } finally {
        running.current = false;
      }
    })();
  };

  const status =
    phase.kind === 'running'
      ? 'Running on this device…'
      : phase.kind === 'error'
        ? phase.message
        : phase.kind === 'done'
          ? 'Finished'
          : 'Ready. Measures index build, search, the worklet, and fuse.js.';

  return (
    <View style={styles.screen}>
      <BenchButton running={phase.kind === 'running'} onPress={run} />
      <Text testID="bench-status" style={styles.status}>
        {status}
      </Text>
      {phase.kind === 'done' ? <BenchSummary result={phase.result} /> : null}
      {phase.kind === 'done' ? <BenchTable report={phase.result.report} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  status: { marginTop: 12, fontSize: 15, color: '#333' },
});
