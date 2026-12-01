# react-native-freak-search

In-memory fuzzy search for React Native. Matching runs in C++ on a background thread pool, so typing into a large list does not block the JS thread.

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

## Development

Working on this repository requires CMake (`>= 3.25`), Node.js (`>= 20`), and Xcode (or Clang with C++20 and Address/Undefined/Thread sanitizers). The Android example also needs the Android SDK, NDK 27.1, and an emulator or device.

```sh
./scripts/check.sh
```

## License

MIT © Jakub Steć
