import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { createIndex } from 'react-native-freak-search';

type WorkOrder = {
  id: string;
  customer: { name: string; account: string };
  site: { city: string; address: string };
  job: { service: string; status: string; scheduled: string };
  revision: number;
};

const ORDER_COUNT = 3200;
const CITIES = ['Boston', 'Denver', 'Austin', 'Seattle', 'Portland', 'Chicago', 'Miami', 'Phoenix'];
const FIRST_NAMES = ['Avery', 'Morgan', 'Taylor', 'Jordan', 'Riley', 'Casey', 'Sam', 'Jamie'];
const LAST_NAMES = ['Reed', 'Patel', 'Nguyen', 'Carter', 'Kim', 'Rivera', 'Brooks', 'Foster'];
const SERVICES = ['HVAC maintenance', 'Electrical inspection', 'Boiler repair', 'Roof assessment'];
const STATUSES = ['All', 'Scheduled', 'In progress', 'Waiting for parts', 'Complete'] as const;
type StatusFilter = (typeof STATUSES)[number];

function makeOrders(): WorkOrder[] {
  return Array.from({ length: ORDER_COUNT }, (_, index) => {
    const n = index + 1;
    return {
      id: `WO-${String(n).padStart(4, '0')}`,
      customer: {
        name: `${FIRST_NAMES[index % FIRST_NAMES.length]!} ${LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length]!}`,
        account: `AC-${String(1000 + (index % 8700)).padStart(4, '0')}`,
      },
      site: {
        city: CITIES[index % CITIES.length]!,
        address: `${100 + (index * 17) % 8900} ${['Oak', 'Lake', 'Market', 'Cedar'][index % 4]} Street`,
      },
      job: {
        service: SERVICES[index % SERVICES.length]!,
        status: ['Scheduled', 'In progress', 'Waiting for parts', 'Complete'][index % 4]!,
        scheduled: `Dec ${8 + (index % 20)}, 2026`,
      },
      revision: 1,
    };
  });
}

function seededOrders(): WorkOrder[] {
  const orders = makeOrders();
  orders[0] = {
    ...orders[0]!,
    customer: { name: 'John Smith', account: 'AC-2048' },
    site: { city: 'Boston', address: '14 Beacon Street' },
    job: { service: 'HVAC inspection', status: 'Scheduled', scheduled: 'Dec 12, 2026' },
  };
  orders[1] = {
    ...orders[1]!,
    customer: { name: 'John Smith', account: 'AC-7712' },
    site: { city: 'Denver', address: '88 Colfax Avenue' },
    job: { service: 'Boiler repair', status: 'In progress', scheduled: 'Dec 13, 2026' },
  };
  orders[2] = {
    ...orders[2]!,
    customer: { name: 'José García', account: 'AC-6631' },
    site: { city: 'Austin', address: '500 Congress Avenue' },
    job: { service: 'Electrical inspection', status: 'Waiting for parts', scheduled: 'Dec 14, 2026' },
  };
  return orders;
}

const INDEX_OPTIONS = {
  getId: (order: WorkOrder) => order.id,
  queryMode: 'allTerms' as const,
  threshold: 0.4,
  keys: [
    { name: 'id', weight: 0.6 },
    { name: 'customer.name', weight: 1.4 },
    { name: 'customer.account', weight: 0.7 },
    { name: 'site.city', weight: 1.2 },
    { name: 'site.address', weight: 0.8 },
    { name: 'job.service', weight: 1 },
    { name: 'job.status', weight: 0.5 },
  ],
};

export function OrderCatalog() {
  const [orders, setOrders] = useState(seededOrders);
  const [index] = useState(() => createIndex(orders, INDEX_OPTIONS));
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [status, setStatus] = useState('Ready · 3,200 work orders');
  const actionSequence = useRef(0);
  const ordersById = useMemo(
    () => new Map(orders.map((order) => [order.id, order])),
    [orders],
  );
  const selectedOrder = selectedId === null ? undefined : ordersById.get(selectedId);
  useEffect(() => {
    if (!selectedId) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setSelectedId(null);
      return true;
    });
    return () => subscription.remove();
  }, [selectedId]);

  const results = useMemo(() => {
    if (!query) return [];
    if (statusFilter === 'All') return index.search(query, { limit: 30 });
    return index.search(query)
      .filter((hit) => ordersById.get(hit.id)?.job.status === statusFilter)
      .slice(0, 30);
  }, [index, ordersById, query, statusFilter]);

  function runSearch(text: string) {
    setQuery(text);
    setStatus(text ? `Searching ${ORDER_COUNT.toLocaleString()} work orders` : `Ready · ${ORDER_COUNT.toLocaleString()} work orders`);
  }

  function withSeededService(current: WorkOrder[], service: string): WorkOrder[] {
    return current.map((order) =>
      order.id === 'WO-0001'
        ? { ...order, job: { ...order.job, service }, revision: order.revision + 1 }
        : order,
    );
  }

  function syncRefresh() {
    actionSequence.current += 1;
    const nextOrders = withSeededService(orders, 'Winterization service');
    index.setDocuments(nextOrders);
    setOrders(nextOrders);
    setStatus('Sync refresh published · 3,200 records · WO-0001 service: Winterization service');
  }

  async function asyncRefresh() {
    const action = ++actionSequence.current;
    const supersededOrders = withSeededService(orders, 'Outdated dispatch update');
    const latestOrders = withSeededService(orders, 'Seasonal furnace tune-up');
    setStatus('Submitting two async snapshots…');
    const superseded = index.setDocumentsAsync(supersededOrders);
    const latest = index.setDocumentsAsync(latestOrders);
    try {
      const [supersededPublished, latestPublished] = await Promise.all([superseded, latest]);
      if (latestPublished) {
        setOrders(latestOrders);
      }
      if (action === actionSequence.current) {
        setStatus(`Async snapshots settled · older published: ${supersededPublished} · latest published: ${latestPublished}${latestPublished ? ' · WO-0001 service: Seasonal furnace tune-up' : ''}`);
      }
    } catch (error) {
      if (action === actionSequence.current) setStatus(`Async refresh error · ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async function failRefresh() {
    const action = ++actionSequence.current;
    const invalidOrder = {
      ...orders[0]!,
      customer: {
        account: orders[0]!.customer.account,
        get name(): string { throw new Error('Simulated customer data read failure'); },
      },
    } as WorkOrder;
    try {
      await index.setDocumentsAsync([invalidOrder, ...orders.slice(1)]);
      if (action === actionSequence.current) setStatus('Unexpected refresh result · invalid customer data was accepted');
    } catch (error) {
      if (action === actionSequence.current) {
        setStatus(`Refresh rejected · ${error instanceof Error ? error.message : String(error)} · ${ORDER_COUNT.toLocaleString()} published records retained`);
      }
    }
  }

  if (selectedOrder) {
    return (
      <View style={styles.container} testID="catalog.detail">
        <Pressable testID="catalog.back" accessibilityRole="button" onPress={() => setSelectedId(null)} style={styles.backButton}>
          <Text style={styles.backText}>‹  Back to work orders</Text>
        </Pressable>
        <Text style={styles.title}>{selectedOrder.id}</Text>
        <View style={styles.detailCard}>
          <Detail label="Customer" value={selectedOrder.customer.name} />
          <Detail label="Account" value={selectedOrder.customer.account} />
          <Detail label="Service" value={selectedOrder.job.service} />
          <Detail label="Status" value={selectedOrder.job.status} />
          <Detail label="Service location" value={`${selectedOrder.site.address}, ${selectedOrder.site.city}`} />
          <Detail label="Scheduled" value={selectedOrder.job.scheduled} />
          <Detail label="Data revision" value={String(selectedOrder.revision)} />
        </View>
        <Text testID="catalog.status" accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Work orders</Text>
      <Text style={styles.subtitle}>Search customers, service locations, and jobs</Text>
      <TextInput
        testID="catalog.search"
        accessibilityLabel="Search work orders"
        style={styles.input}
        placeholder="Try John Smith, Denver, or WO-0001"
        value={query}
        autoCorrect={false}
        autoCapitalize="none"
        clearButtonMode="while-editing"
        returnKeyType="search"
        onChangeText={runSearch}
      />
      <View style={styles.actions}>
        <Action testID="catalog.refresh.sync" label="Sync refresh" onPress={syncRefresh} />
        <Action testID="catalog.refresh.async" label="Async refresh" onPress={asyncRefresh} />
        <Action testID="catalog.refresh.fail" label="Simulate error" onPress={failRefresh} />
      </View>
      <View style={styles.statusLine}>
        <Text testID="catalog.status" accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.filters} contentContainerStyle={styles.filterContent}>
        {STATUSES.map((filter) => (
          <Pressable
            key={filter}
            testID={`catalog.filter.${filter.toLowerCase().replace(/ /g, '-')}`}
            accessibilityRole="button"
            accessibilityState={{ selected: statusFilter === filter }}
            onPress={() => setStatusFilter(filter)}
            style={[styles.filterButton, statusFilter === filter && styles.filterSelected]}
          >
            <Text style={[styles.filterText, statusFilter === filter && styles.filterTextSelected]}>{filter}</Text>
          </Pressable>
        ))}
      </ScrollView>
      <Text testID="catalog.results" accessibilityLabel={`${results.length} search results`} style={styles.resultCount}>
        {query ? `${results.length} results${statusFilter === 'All' ? '' : ` · ${statusFilter}`}` : 'Enter a search to find a work order'}
      </Text>
      <FlatList
        testID="catalog.list"
        style={styles.list}
        data={results}
        keyExtractor={(hit) => hit.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={query ? <Text style={styles.empty}>No matching work orders</Text> : undefined}
        renderItem={({ item }) => {
          const order = ordersById.get(item.id);
          if (!order) return null;
          return (
            <Pressable
              testID={`catalog.row.${order.id}`}
              accessibilityRole="button"
              accessibilityLabel={`${order.customer.name}, ${order.site.city}, ${order.id}, ${order.job.service}`}
              onPress={() => setSelectedId(order.id)}
              style={styles.row}
            >
              <View style={styles.rowHeading}>
                <Text style={styles.rowName}>{order.customer.name}</Text>
                <Text style={styles.rowId}>{order.id}</Text>
              </View>
              <Text style={styles.rowMeta}>{order.job.service} · {order.site.city}</Text>
              <Text style={styles.rowStatus}>{order.job.status} · {order.job.scheduled}</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue}>{value}</Text>
    </View>
  );
}

function Action({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  return (
    <Pressable testID={testID} accessibilityRole="button" onPress={onPress} style={styles.action}>
      <Text style={styles.actionText}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f5f7f6', padding: 16 },
  title: { color: '#14231f', fontSize: 28, fontWeight: '800', marginTop: 4 },
  subtitle: { color: '#62716c', fontSize: 14, marginTop: 4, marginBottom: 14 },
  input: { backgroundColor: '#fff', borderColor: '#d8e0dc', borderWidth: 1, borderRadius: 10, paddingHorizontal: 13, paddingVertical: 11, fontSize: 16, color: '#14231f' },
  actions: { flexDirection: 'row', gap: 7, marginTop: 10 },
  action: { flex: 1, minHeight: 40, borderRadius: 8, backgroundColor: '#e2eee9', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  actionText: { color: '#175a48', fontSize: 12, fontWeight: '700' },
  statusLine: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  status: { flex: 1, color: '#52625c', fontSize: 12 },
  resultCount: { color: '#243a33', fontWeight: '700', fontSize: 13, marginBottom: 6 },
  filters: { flexGrow: 0, marginTop: 4, marginBottom: 8 },
  filterContent: { gap: 7 },
  filterButton: { backgroundColor: '#e8eeeb', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 },
  filterSelected: { backgroundColor: '#176b55' },
  filterText: { color: '#43564d', fontSize: 12, fontWeight: '600' },
  filterTextSelected: { color: '#fff' },
  list: { flex: 1 },
  row: { backgroundColor: '#fff', borderRadius: 10, borderColor: '#e0e6e3', borderWidth: 1, padding: 12, marginBottom: 8 },
  rowHeading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  rowName: { color: '#182b24', fontSize: 16, fontWeight: '700' },
  rowId: { color: '#60716a', fontSize: 12, fontWeight: '700' },
  rowMeta: { color: '#344b42', fontSize: 13, marginTop: 4 },
  rowStatus: { color: '#77857f', fontSize: 12, marginTop: 4 },
  empty: { color: '#6f7d77', textAlign: 'center', padding: 24 },
  backButton: { alignSelf: 'flex-start', paddingVertical: 10, paddingRight: 12 },
  backText: { color: '#176b55', fontSize: 16, fontWeight: '700' },
  detailCard: { backgroundColor: '#fff', borderRadius: 12, borderWidth: 1, borderColor: '#e0e6e3', paddingHorizontal: 14, marginTop: 18 },
  detailRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#edf0ee' },
  detailLabel: { color: '#74817b', fontSize: 12, marginBottom: 3 },
  detailValue: { color: '#182b24', fontSize: 16, fontWeight: '600' },
});
