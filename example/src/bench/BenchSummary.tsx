import { StyleSheet, Text, View } from 'react-native';

import type { DeviceBenchResult } from './runDeviceBench';

export function BenchSummary({ result }: { readonly result: DeviceBenchResult }) {
  const { report, file } = result;
  const { metadata } = report;
  const engine = metadata.hermesVersion === null ? metadata.jsEngine : `${metadata.jsEngine} ${metadata.hermesVersion}`;
  const dev = metadata.dev ? ' · __DEV__' : '';
  return (
    <View testID="bench-summary">
      <Text style={styles.line}>{`${report.corpusSize} contacts · ${report.query} · limit ${report.limit}`}</Text>
      <Text style={styles.line}>
        {`${metadata.deviceModel} · ${metadata.platform} ${metadata.osVersion} · ${metadata.buildConfiguration}${dev} · ${engine}`}
      </Text>
      <Text testID="bench-file" style={styles.line}>
        {file}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  line: { marginTop: 4, color: '#444', fontSize: 13 },
});
