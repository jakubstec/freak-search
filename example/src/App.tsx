import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { BenchScreen } from './bench/BenchScreen';
import { maybeRunDeviceBench } from './bench/maybeRunDeviceBench';
import { ScreenPicker, type ExampleScreen } from './ScreenPicker';
import { DirectoryScreen } from './DirectoryScreen';
import { OrderCatalog } from './OrderCatalog';
import { SearchScreen } from './SearchScreen';

export default function App() {
  const [screen, setScreen] = useState<ExampleScreen>('search');

  useEffect(() => {
    void maybeRunDeviceBench();
  }, []);

  return (
    <View style={styles.container}>
      <ScreenPicker screen={screen} onChange={setScreen} />
      <View style={screen === 'search' ? styles.screen : styles.hidden}>
        <SearchScreen />
      </View>
      {screen === 'directory' && <DirectoryScreen />}
      {screen === 'orders' && <OrderCatalog />}
      <View style={screen === 'bench' ? styles.screen : styles.hidden}>
        <BenchScreen />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingTop: 64, paddingHorizontal: 16 },
  screen: { flex: 1 },
  hidden: { display: 'none' },
});
