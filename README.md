# react-native-freak-search

On-device fuzzy search for React Native and React Native Web. Use it for offline contact lookup, a product picker, or search-as-you-type filtering in a FlatList. The in-memory index ranks matches across weighted fields and returns character ranges for highlighting. For example, searching `jose` can match `José García` and return the range of the first name in the original string.

Use `useSearch` for interactive suggestions on iOS and Android. It runs queries on a worklet so the React Native JS thread can handle the next keystroke. Use `createIndex` for synchronous queries. On web, both APIs use fuse.js 7.5.0.

## Integration and platform support

| Platform | Search engine | Dependencies |
| --- | --- | --- |
| iOS and Android | C++ thread pool via Nitro Modules | `react-native-nitro-modules`; `react-native-worklets` for `useSearch` and background index updates |
| Web | fuse.js on the JS thread | `fuse.js@7.5.0` |

Install the library and its native peers in your React Native app:

```sh
npm install react-native-freak-search react-native-nitro-modules@0.37.2 react-native-worklets@0.13.2
```

For web, install `fuse.js@7.5.0` alongside the library. To try a release candidate before publication, substitute the local `.tgz` path for `react-native-freak-search` in the install command.

The example uses React Native 0.88.0, Nitro Modules 0.37.2 and Worklets 0.13.2. Native apps using the hook or background index updates need the `react-native-worklets/plugin` Babel plugin and a native rebuild. Expo apps need a custom development build. [Example Babel configuration](example/babel.config.js)

The index keeps a copy of the searchable fields in memory. It suits collections that get searched frequently between updates. For data already in SQLite, frequent full rebuilds or full-text document search, consider SQLite FTS5. Native text normalization covers ASCII, Latin-1 and Latin Extended-A.

## Search as you type

```tsx
import { FlatList, Text, TextInput } from 'react-native';
import { useSearch } from 'react-native-freak-search';

type Contact = { id: string; name: string; email: string };
const options = {
  getId: (contact: Contact) => contact.id,
  keys: ['name', { name: 'email', weight: 0.5 }],
};

export function ContactSearch({ contacts }: { contacts: Contact[] }) {
  const { results, search } = useSearch(contacts, options);

  return (
    <>
      <TextInput
        placeholder="Search contacts"
        onChangeText={(text) => search(text, { limit: 20 })}
      />
      <FlatList
        data={results}
        keyExtractor={(hit) => hit.id}
        renderItem={({ item }) => <Text>{item.id}</Text>}
      />
    </>
  );
}
```

On native, a new keystroke cancels the previous search. The hook publishes the latest result and releases the native index on unmount. Each hit contains the document ID, score and match ranges, so the app can look up the original record or highlight matching text.

## Search 40,000 contacts

![Plain JavaScript substring search and Freak Search on the same contacts](docs/media/js-loop-comparison.gif)

**Left: a plain JS loop on Hermes. Right: Freak Search on an eight-thread worklet.** Both search the same names and email addresses. Watch the final edit from `john` to `jhon`: the substring search returns an empty list, while fuzzy search still returns 20 suggestions.

### Plain JavaScript vs. fuzzy search

Each cell shows **median / p95 time to result** in milliseconds, followed by the number of hits returned (limit 20). The recording shows individual calls. This table uses a separate iPhone 17 simulator run, Release Hermes on an Apple M5 Pro.

| Engine | `john` · matching substring | `jhon` · typo |
| --- | ---: | ---: |
| Plain JS: `for` + `includes()` | 0.015 / 0.022 ms · 20 hits | 3.906 / 3.969 ms · 0 hits |
| Freak Search: worklet | 1.965 / 3.079 ms · 20 hits | 2.144 / 2.753 ms · 20 hits |
| fuse.js 7.5.0: JS thread | 667.634 / 677.444 ms · 20 hits | 744.613 / 752.762 ms · 20 hits |

For `john`, the JS loop stops as soon as it finds 20 matches in input order. For `jhon`, it examines all 40,000 contacts. The fuzzy engines rank candidates and return scores and match ranges. This corpus repeats common names, so early exit particularly favors the literal search for `john`.

All engines prepare their data before timing. The loop lowercases names and email addresses once. Each query gets one warm-up and 21 measured calls per engine, with engine order rotating between rounds. Worklet timing includes dispatch and return to JS. Rendering is outside the measurement. [Raw samples](benchmarks/ios-simulator-js-loop.json) · [Simulator comparison entry point](example/qa/compareSearch.js)

### Comparing the two fuzzy engines

![The same contact search running with fuse.js and Freak Search](docs/media/search-comparison.gif)

**Left: fuse.js on the JS thread. Right: native search on a worklet.** Two runs on an iPhone 17 Pro simulator are shown side by side at playback speed. Each replays `j` → `jh` → `jho` → `jhon` automatically. The timer measures a single search call until its hits return. Both finish with Jon Snow (#2) first. The table below summarizes a separate run that repeats the final query.

### How long until the results arrive?

Both paths searched a prebuilt index of the same 40,000 contacts for `jhon`, using name and email and returning up to 20 hits. Each row summarizes 21 queries. Times end when results are available to JavaScript, before React renders the list.

| Search path | Median | 95th percentile |
| --- | ---: | ---: |
| fuse.js 7.5.0 on the React Native JS thread | 729.78 ms | 742.65 ms |
| Freak Search on a worklet, including dispatch and return | **1.79 ms** | **2.08 ms** |
| Freak Search called synchronously on the JS thread | 1.54 ms | 1.59 ms |

The two native rows use eight search threads. Dispatching the worklet search took a median **0.021 ms** on the React Native JS thread. Building the native index took **27.97 ms** at the median.

Measured on the **iPhone 17 simulator** running iOS 26.3.1, hosted on an Apple M5 Pro with macOS 26.7.3. The app ran in Release with Hermes 260318099.0.4. Simulator timings reflect the host processor. [Raw timing samples](benchmarks/ios-simulator-iphone17-m5-pro.json)

<details>
<summary>All timings and how to repeat the benchmark</summary>

| Operation | p50 (ms) | p95 (ms) |
| --- | ---: | ---: |
| Index build (1 thread) | 28.415 | 28.578 |
| Synchronous search (1 thread) | 9.731 | 9.869 |
| Index build (2 threads) | 28.357 | 29.711 |
| Synchronous search (2 threads) | 4.973 | 5.508 |
| Index build (4 threads) | 27.941 | 28.426 |
| Synchronous search (4 threads) | 2.588 | 2.647 |
| Index build (8 threads) | 27.969 | 28.585 |
| Synchronous search (8 threads) | 1.543 | 1.590 |
| Worklet dispatch (8 threads) | 0.021 | 0.029 |
| Worklet time to result | 1.787 | 2.083 |
| fuse.js search | 729.778 | 742.649 |

The example uses a deterministic corpus with name weighted at 1 and email at 0.5. For each thread count, it times five calls to `setDocuments` across the native bridge and 21 synchronous searches. It then measures worklet dispatch, elapsed time to receive the worklet result, and 21 searches using the package’s fuse.js adapter. Percentiles use linear interpolation.

Open **Bench → Run benchmark** in the example. With Metro, the host writes the report to `benchmarks/results/latest.json`. In a bundled Release build, filter the device log for `FREAK_BENCH_JSON`, select the run number shown on screen and concatenate the numbered payloads in order.

</details>

## Try the example

Use Node 22.22.2+ on the 22.x line, 24.15.0+ on the 24.x line, or 26+. From a checkout on macOS with Xcode and Bundler installed, run:

```sh
npm ci
cd example
bundle install
cd ios
bundle exec pod install
cd ../..
npm run ios --workspace react-native-freak-search-example
```

For Android, start an emulator or connect a device and run `npm run android --workspace react-native-freak-search-example` after `npm ci`. The **Search** tab includes the same 40,000 contacts as the benchmark.

## Use a synchronous index

```ts
import { createIndex } from 'react-native-freak-search';

const index = createIndex(
  [{ id: '42', name: 'José García' }],
  { getId: (contact) => contact.id, keys: ['name'] },
);
const [hit] = index.search('jose', { limit: 1 });
console.log(hit?.id, hit?.matches[0]?.indices); // '42', [[0, 3]]
```

- **Ranking.** Lower scores rank first. Ties follow input order. `limit` caps the number of hits and `maxScore` filters weak results.
- **Fields.** Use string field paths, including dotted paths, and optional positive weights. IDs are strings. Each `matches` entry contains a field key and inclusive UTF-16 ranges in the original string.
- **Updates.** `index.setDocuments(documents)` synchronously rebuilds the collection. `index.ready` resolves immediately and `index.isReady()` returns true for the current engines.
- **Matching options.** Pass the options below when creating the index or mounting the hook. Native and web accept the same settings. By default, each query is matched as a whole.

| Option | Default |
| --- | --- |
| `queryMode` | `'whole'` |
| `threshold` | `0.6` |
| `ignoreDiacritics`, `ignoreLocation`, `includeMatches` | `true` |
| `isCaseSensitive` | `false` |
| `minMatchCharLength` | `1` |

### Replace a large collection

Call `setDocumentsAsync` on an index returned by `createIndex` to keep the current collection searchable while preparing its replacement. On iOS and Android with the updated native library and React Native Worklets, the index reads documents in batches and builds the replacement on a worker. Pass a dense array and keep its order, indexed fields and IDs stable until the Promise settles.

```ts
const update = index.setDocumentsAsync(nextContacts);
const currentHits = index.search('smith');
const published = await update;
```

The Promise resolves to `true` when the replacement becomes searchable, or `false` if a newer `setDocuments` or `setDocumentsAsync` call supersedes it before publication. A failed replacement rejects its Promise and leaves the last published collection available. On web, on older native builds, and when Worklets is unavailable, the method builds synchronously on the calling thread and can block input.

### Search for words across fields

Set `queryMode: 'allTerms'` to find every word in any indexed field, in any order. For example, `smith john` can match a contact with `firstName: 'John'` and `lastName: 'Smith'`. Each distinct word uses the same fuzzy matching settings as a whole query. The index averages the per-word scores, applies `maxScore` and returns the best `limit` hits. Results highlight matching ranges in each original field. More distinct words can require additional scans.

Set `includeMatches: false` for a ranked list with empty highlight arrays. `threshold` accepts finite values from 0 to 1. `minMatchCharLength` accepts integers from 1 to 4,294,967,295. Both platforms reject values outside these ranges.

## Development

Run `./scripts/check.sh` for the C++ builds, sanitizers, differential fixtures and Jest suite. Run `npm run typecheck` for TypeScript. The iOS simulator harness exercises repeated mounts, query changes and native resource cleanup. [Simulator test instructions](example/qa/README.md)

## License

MIT © Jakub Steć
