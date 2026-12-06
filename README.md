# react-native-freak-search

In-memory fuzzy search for React Native. On iOS and Android, `createIndex().search()` waits synchronously for the C++ thread pool. Use `useSearch` for interactive lists so the search runs on a worklet and the React Native JS thread can handle the next keystroke.

The package is not on npm yet. The API below is the contract we are implementing.

## Install

```sh
npm install react-native-freak-search react-native-nitro-modules react-native-worklets
cd ios && pod install
```

`react-native-nitro-modules` and `react-native-worklets` are peer dependencies. Web also needs `fuse.js`.

## Usage

```ts
import { createIndex } from 'react-native-freak-search'

const index = createIndex(contacts, {
  getId: (c) => c.id,
  keys: ['name', { name: 'email', weight: 0.5 }],
})

const hits = index.search('jhon', { limit: 20 })
// [{ id: '42', score: 0.12, matches: [{ key: 'name', indices: [[0, 3]] }] }, ...]
```

```tsx
function ContactPicker({ contacts }) {
  const { results, search } = useSearch(contacts, {
    getId: (c) => c.id,
    keys: ['name', 'email'],
  })

  return (
    <>
      <TextInput onChangeText={search} />
      <FlatList data={results} renderItem={({ item }) => <Row hit={item} />} />
    </>
  )
}
```

`useSearch` keeps one worker runtime alive and cancels a query when a newer keystroke arrives.

## Behaviour

- Typo-tolerant Bitap matching, ranked like fuse.js so a swap does not reshuffle results.
- Weighted keys, including dotted paths: `['name', { name: 'email', weight: 0.5 }]`.
- Match ranges for highlighting, without re-running the matcher in JS.
- `limit` (top-K) and `maxScore` (drop weak hits) are separate from matcher `threshold`.
- Diacritic folding on by default: `jose` finds `José`.
- Same API on iOS, Android, and web. Native uses the C++ pool; web delegates to fuse.js and does not get the speedup.

## How it works

Documents are copied into native memory once — a contiguous buffer of normalised text plus an offset table. A query is dispatched off the JS thread and scanned in parallel. What comes back is ids, scores, and match ranges, not the original objects.

## API

### `createIndex(documents, options)`

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `getId` | `(doc: T) => Id` | — | Required. Results are ids. |
| `keys` | `(string \| { name, weight })[]` | — | Field paths. |
| `threshold` | `number` | `0.6` | Matcher sensitivity, same meaning as fuse.js. |
| `ignoreDiacritics` | `boolean` | `true` | fuse.js defaults this off. |
| `ignoreLocation` | `boolean` | `true` | fuse.js defaults this off. |
| `isCaseSensitive` | `boolean` | `false` | |
| `includeMatches` | `boolean` | `true` | Match ranges for highlighting. |
| `minMatchCharLength` | `number` | `1` | |

### `index.search(query, options?)`

| Option | Type | Notes |
| --- | --- | --- |
| `limit` | `number` | Top-K, selected natively. |
| `maxScore` | `number` | Drops weak hits. Separate from `threshold`. |

Returns `{ id, score, matches? }[]`. `matches[].indices` are inclusive `[start, end]` UTF-16 code-unit tuples in the original string — the same shape as fuse.js `RangeTuple`.

Score follows fuse.js: `0` is a perfect match, `1` is the worst. An empty or whitespace-only query returns the first `limit` records (or all records when `limit` is omitted) in input order with `score: 0` and no `matches`.

### `index.setDocuments(documents)`

Replaces the collection and rebuilds the index off the JS thread. Incremental `add` / `remove` are later; the name is chosen so they can land without a rename.

### `index.ready` / `index.isReady`

On native (and on the fuse.js web path) `ready` is already resolved. The methods exist so a later web engine can initialise without a breaking change. `search()` is synchronous and does not reject; `useSearch` waits on `ready`.

## Platforms

| Platform | Engine | Parallel |
| --- | --- | --- |
| iOS | C++ via Nitro Modules | Yes |
| Android | C++ via Nitro Modules | Yes |
| Web | fuse.js | No |

Expo Go is not supported — the native path needs a custom dev client.

## When not to use this

- A few hundred items. fuse.js is enough; a native module is not worth the build step.
- Web only. Use fuse.js (and `fuse.js/worker` if you want it off the main thread).
- Data that does not fit in memory, or already lives in SQLite. Use FTS5.
- Full-text search over documents (stemming, stop words, BM25). Different problem.
- The collection is rewritten faster than it can be copied across the JS → C++ bridge, and you cannot produce a diff. v1 rebuilds the whole index (`setDocuments`).
- CJK or Thai. v1 normalises ASCII plus Latin-1 and Latin Extended-A.

## Device benchmark

Launch the example on a physical phone, open **Bench**, and tap **Run benchmark**. A Metro-connected run saves the report to `benchmarks/results/latest.json` on the host. Bundled Release builds log the report in numbered parts to fit device log limits. Filter for `FREAK_BENCH_JSON <run> <part>/<total>`, select the run number shown on the Bench screen, and concatenate the payloads in ascending part order without line breaks. Keep the report with the measurements so readers can check the phone model, OS version, JavaScript engine, and build configuration.

The example searches 40,000 generated contacts by name and email for `jhon`, with a limit of 20 hits. For each tested thread count, it times five calls to `setDocuments` across the native bridge and 21 synchronous searches. It also measures 21 worklet searches, recording dispatch time and elapsed time until results arrive, and 21 searches on a prebuilt fuse.js index on the JavaScript thread. The report includes raw times in milliseconds and interpolated p50 and p95 values for each series.

### iOS Simulator results

This run used the iPhone 17 simulator profile on iOS 26.3.1, hosted on an Apple M5 Pro running macOS 26.7.3. The app ran in Release with Hermes 260318099.0.4. Simulator timings reflect the host processor. [Raw samples](benchmarks/ios-simulator-iphone17-m5-pro.json)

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

## Development

Working on this repository requires CMake (`>= 3.25`), Node.js (`>= 20`), and Xcode (or Clang with C++20 and Address/Undefined/Thread sanitizers). The Android example also needs the Android SDK, NDK 27.1, and an emulator or device.

```sh
./scripts/check.sh
```

## License

MIT © Jakub Steć
