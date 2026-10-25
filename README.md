<div align="center">

# react-native-freak-search

**Native multithreaded search for React Native — off the JS thread, so typing never stutters.**

[![npm](https://img.shields.io/npm/v/react-native-frq-search?color=cb3837&label=npm)](https://www.npmjs.com/package/react-native-frq-search)
[![downloads](https://img.shields.io/npm/dw/react-native-frq-search)](https://www.npmjs.com/package/react-native-frq-search)
[![license](https://img.shields.io/npm/l/react-native-frq-search)](./LICENSE)
[![platforms](https://img.shields.io/badge/platforms-ios%20%7C%20android%20%7C%20web-lightgrey)](#platform-support)

</div>

> [!WARNING]
> **Early development — nothing here works yet.** The architecture is designed and the research
> is done, but there is no working code, no published package, and no measured benchmarks. Every
> number below is a placeholder until it comes off a real device. The badges above will 404 until
> the first release. Watch the repo if you want to know when that changes.

---

## Demo

<!-- MEDIA: replace with the real recording once the example app runs.
     Planned file: docs/media/demo-typing.gif -->

<div align="center">

<!-- ![Typing through 100,000 contacts at 60fps](docs/media/demo-typing.gif) -->

**`docs/media/demo-typing.gif`** — placeholder

_Typing through 100,000 contacts. Left: this library. Right: the same list with a JS matcher.
Same device, same dataset, recorded in one take with a frame counter visible._

</div>

Recordings planned, so the claims are watchable rather than just asserted:

| Recording | What it should show | File |
| --- | --- | --- |
| Side-by-side typing | 100k contacts, ours vs fuse.js, frame counter on screen | `docs/media/demo-typing.gif` |
| Frame graph overlay | Perf monitor running while typing fast, JS thread staying flat | `docs/media/demo-frames.mp4` |
| Cold start | Index build on 100k records, time to first usable query | `docs/media/demo-build.mp4` |
| Low-end Android | The same test on a cheap device, where this should matter most | `docs/media/demo-lowend.mp4` |
| Highlighting | Match ranges rendered as you type, no JS re-matching | `docs/media/demo-highlight.gif` |

A [web demo](#web) is planned too, built with React Native Web. It runs on the web fallback, so
treat it as a way to feel the interaction and compare ranking — not as a performance demo.

## Install

```sh
npm install react-native-frq-search react-native-nitro-modules react-native-worklets
cd ios && pod install
```

`react-native-nitro-modules` and `react-native-worklets` are peer dependencies. `fuse.js` is an
optional peer dependency, needed only if you ship [web](#web).

## Quick start

```ts
import { createIndex } from 'react-native-frq-search'

const index = createIndex(contacts, {
  getId: (c) => c.id,
  keys: ['name', { name: 'email', weight: 0.5 }],
})

const hits = index.search('jhon', { limit: 20 })
// [{ id: '42', score: 0.12, matches: [{ key: 'name', indices: [[0, 3]] }] }, ...]
```

With the hook, which keeps one worker runtime alive and cancels superseded queries for you:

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

## What it does

- **Runs off the JS thread.** Queries are dispatched from a worklet runtime and executed by a C++
  thread pool. The JS thread hands over a string and gets ids back.
- **Typo-tolerant by default.** Bitap matching, behaviour-compatible with fuse.js, so swapping it
  in doesn't change which results your users see or in what order.
- **Returns match ranges.** Highlight matched characters without re-running the match in JS.
- **Weighted multi-field keys.** `['name', { name: 'email', weight: 0.5 }]`, nested paths included.
- **Top-K with a real cutoff.** `limit` for the count, `maxScore` for dropping weak hits.
- **Cancels superseded queries.** The common case when someone is typing. Not unique to us —
  SQLite has `sqlite3_interrupt()` and op-sqlite exposes it.
- **Diacritic folding on by default.** `jose` finds `José`.
- **One API across iOS, Android and web.** Native where it can be, fuse.js where it can't.

## How it works

Four ideas, in order of how much they matter.

**The data lives in C++, not JS.** You hand items over once. Internally they become one contiguous
byte buffer of normalised text plus an offset table — not 100,000 separate JS objects scattered
across the heap. Scanning memory in a straight line is something CPUs are extremely good at, and
it's most of the win.

**The index is shared across runtimes for free.** A Nitro `HybridObject` is a `shared_ptr` to C++,
and `react-native-nitro-modules` teaches `react-native-worklets` how to pass one across a runtime
boundary by boxing the pointer. So a worklet on a background thread and your React component both
reference the same native memory, with no copying and no serialisation.

**Matching is parallel, in C++.** Persistent worker threads pull chunks from a shared atomic
cursor, which load-balances naturally when some candidates are more expensive than others. Below a
size threshold the query runs inline instead, because waking a thread pool costs more than the work
saved — that threshold comes from benchmarks, not from a guess.

**Only ids cross back.** Results stay native. What returns to JS is a reusable `ArrayBuffer` of ids,
scores and match ranges, allocated once and reused across queries, so a keystroke allocates nothing.

## API

<!-- Expand into a full reference once the surface is implemented. -->

### `createIndex(documents, options)`

| Option | Type | Default | Notes |
| --- | --- | --- | --- |
| `getId` | `(doc: T) => Id` | — | Required. Results are ids, not documents. |
| `keys` | `(string \| { name, weight })[]` | — | Field paths. Dotted paths supported. |
| `threshold` | `number` | `0.6` | Matcher sensitivity, same meaning as fuse.js. |
| `ignoreDiacritics` | `boolean` | `true` | fuse.js defaults this off; we don't. |
| `ignoreLocation` | `boolean` | `true` | fuse.js defaults this off; we don't. |
| `isCaseSensitive` | `boolean` | `false` | |
| `includeMatches` | `boolean` | `true` | Match ranges for highlighting. |
| `minMatchCharLength` | `number` | `1` | |

### `index.search(query, options?)`

| Option | Type | Notes |
| --- | --- | --- |
| `limit` | `number` | Top-K, heap-selected natively. |
| `maxScore` | `number` | Drops weak hits. Separate from `threshold` on purpose. |

Returns `{ id, score, matches? }[]`, where `matches[].indices` are `[start, end]` tuples with an
inclusive end — the same shape as fuse.js `RangeTuple`, so highlight code ports unchanged.

### `index.setDocuments(documents)`

Replaces the collection and rebuilds the index off the JS thread. Incremental `add` / `remove` are
v2; this is named so they can arrive without a rename.

### `index.ready` / `index.isReady`

Present on every platform from v1, even though on native and on the fuse.js web path `ready` is
already resolved and `isReady` is always `true`. The contract exists so a later web engine
(a Worker we own, or WASM) can initialise without a breaking change. `search()` stays synchronous
and never rejects; `useSearch` waits on `ready` internally.

## Benchmarks

**Nothing measured yet.** This section exists so the methodology is committed to *before* any
numbers show up, which is the only way a benchmark table is worth reading.

### Rules we're holding ourselves to

- On a **real device**, release build. Not Node, not a simulator.
- Reporting **index build time and peak memory** next to query time. A structure that queries fast
  but takes 300 ms to build is not fast, and hiding build cost is how index-heavy approaches
  flatter themselves.
- Reporting **JS thread occupancy**, because "doesn't block the JS thread" is the actual claim and
  should be measured rather than asserted. Occupancy is compared against fuse.js *and* against
  op-sqlite `executeAsync`, because the latter already leaves the JS thread.
- Reporting **p50 / p95 / p99 per keystroke**, not just a mean. Search-as-you-type is felt at the
  tail; a good average with a bad p99 still stutters.
- **Scaling 1 to N threads**, so the parallel speedup is visible instead of implied.
- **Result-count sensitivity.** We return ids in a reused `ArrayBuffer`; FTS5 marshals rows. The
  gap widens with result count, so a table fixed at `limit: 20` understates us and unlimited
  overstates. Report both.
- Same corpus, same queries, matched options for every library in the comparison.
- FTS5 is measured in three configurations, because they are different tools: `unicode61` with a
  prefix index, `trigram` for substring, and an FTS5 table in a `:memory:` database so disk is not
  in the comparison. Use `executeAsync`. Report **index build time and database size** next to
  query latency.
- Benchmark code lives in the example app and is runnable by anyone who doubts the numbers.

Do not benchmark things that cannot run in React Native (`fuse.js/worker`, FlexSearch workers,
`rapid-fuzzy`), libraries that solve a different problem (`match-sorter` is a ranking ladder, not
typo-tolerant fuzzy), or numbers measured in Node or a simulator. The Chrome figures in the
details below are labelled as such and are not a mobile baseline.

### Charts planned

| Chart | Question it answers | Compared against |
| --- | --- | --- |
| Query latency vs corpus size (log-log) | How does it scale from 1k to 1M? | fuse.js, fuzzysort, SQLite FTS5 |
| Thread scaling, 1 to N | Is the parallelism real, and where does it plateau? | ourselves, single-threaded |
| Latency distribution per keystroke | Does the tail stutter? | fuse.js |
| JS thread occupancy timeline | Is the JS thread actually free? | fuse.js, SQLite FTS5 |
| Index build time + peak memory | What does the speed cost upfront? | fuse.js, SQLite FTS5 |
| Latency vs query length | Does the Bitap chunking hurt long queries? | fuse.js |
| Low-end vs flagship device | Does it help where help is needed? | fuse.js |

### Query latency

| Records | frq-search | fuse.js | fuzzysort | SQLite FTS5 |
| --- | --- | --- | --- | --- |
| 1,000 | — | — | — | — |
| 10,000 | — | — | — | — |
| 100,000 | — | — | — | — |
| 1,000,000 | — | — | — | — |

### Index build and memory

| Records | Build time | Peak memory | Bytes per record |
| --- | --- | --- | --- |
| 10,000 | — | — | — |
| 100,000 | — | — | — |
| 1,000,000 | — | — | — |

### Thread scaling

| Threads | Latency at 100k | Speedup |
| --- | --- | --- |
| 1 | — | 1.00x |
| 2 | — | — |
| 4 | — | — |
| 8 | — | — |

### Test devices

| Device | OS | Cores | Role |
| --- | --- | --- | --- |
| — | — | — | Flagship iOS |
| — | — | — | Flagship Android |
| — | — | — | Low-end Android |

<details>
<summary>Reference points from other people's published numbers</summary>

Not our measurements, and not measured on a phone — listed only so there is a sense of scale
before our own table is filled in. fuse.js publishes **6,276 ms** for 100,000 documents across
four keys in Chrome, single-threaded, and **1,338 ms** with 8 Web Workers (a 4.69x speedup). The
speedup is real; the point is that 4.69x applied to a 6.3 second baseline is still 1.3 seconds,
and that Web Workers don't exist in React Native anyway.

</details>

## Platform support

| Platform | Implementation | Parallel |
| --- | --- | --- |
| iOS | C++ via Nitro Modules | Yes, C++ thread pool |
| Android | C++ via Nitro Modules | Yes, C++ thread pool |
| Web | delegates to `fuse.js` | No |

## Web

The same API works on the web, where it delegates to `fuse.js` itself rather than to native code.
`fuse.js` is an optional peer dependency, so native-only projects don't install it.

Be clear about what that buys you: **on the web there is no speedup.** You get fuse.js's speed, on
the main thread, because that's what it is. The point is that one codebase ships to iOS, Android
and web without branching on platform, and ranking is identical everywhere. Native gets the
parallel path; web is no worse off than if you'd used fuse.js directly.

## Roadmap

**v1** — read-only index, fuse.js-compatible matcher, weighted multi-field keys, match ranges,
top-K, parallel scan, worklet dispatch, web fallback, benchmarks and differential tests.

**v2** — `prefix` matcher (tokenised, tiered ranking), incremental `add` / `remove`, native result
sorting for consumers whose real cost is ordering rather than matching.

**v3**, conditional on benchmarks showing the need — n-gram prefilter above ~100k records, an
fzf-style subsequence matcher, token search with IDF weighting.

## When not to use this

- **You have a few hundred items.** `fuse.js` is fine. A native module is not worth a build step
  for a list that fits on a screen or two.
- **You only ship web.** Use `fuse.js` and its `fuse.js/worker` build. This library would add a
  layer and give you nothing.
- **You're on Expo Go.** The native path needs a custom dev client.
- **Your data lives on disk and doesn't fit in memory.** This is an in-memory index. Use SQLite
  FTS5, which is built for exactly that.
- **The collection is rewritten faster than you can copy it.** v1 replaces the whole index
  (`setDocuments`). Building the native blob is cheap; pushing every string across the JS→C++
  bridge is not. If your store emits the entire list on every small change and you cannot
  produce a diff, stay in JS — or wait for v2 `add`/`remove`, which still needs *you* to say
  what changed.
- **You need full-text search over documents** with stemming, stop words and BM25. Different
  problem. MiniSearch, Orama, or FTS5.
- **You need CJK or Thai.** v1 normalises ASCII plus Latin-1 and Latin Extended-A. Scripts without
  word boundaries need different tokenisation and aren't handled.
- **Your bottleneck isn't matching.** Measure first. In a lot of apps the real cost is transforming
  and re-sorting data around the search, not the search itself.

## Alternatives

An honest survey, because the field is not empty and pretending otherwise would be easy to
disprove.

**The gap this fills is a conjunction, not a single missing adjective.** Native search that
leaves the JS thread already exists — it is SQLite FTS5 behind op-sqlite's C++ thread pool.
Nothing we have found does all of: **in-memory**, **typo-tolerant fuzzy**, **one query scanned
across cores**, and **match ranges as integer offsets**. That is the claim. Anything broader is
easy to disprove.

### SQLite FTS5 — the real incumbent

Available in React Native through [op-sqlite](https://github.com/op-engineering/op-sqlite)
(`fts5: true` is opt-in at build time; ~127k weekly downloads) and
[expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/), where FTS3/4/5 are **enabled
by default**. It is genuinely native, genuinely maintained, and **already off the JS thread**:
op-sqlite 18.1.1 ships `OPThreadPool` (`std::vector<std::thread>`, `queue_work`, results via
`invokeAsync`). Prefer it when your data is already in SQLite, when it doesn't fit in memory, or
when you need real full-text search with ranking over documents.

The differences that remain, stated narrowly:

- **No typo tolerance.** Prefix (`token*`) and substring (trigram tokenizer) only. `spellfix1` is
  a loadable FTS4 companion, not in the amalgamation, and not shipped by any of the RN SQLite
  packages. Trigram queries shorter than three characters match nothing.
- **One query, one thread.** The pool gives a non-blocking UI and concurrency *between* queries.
  It does not scan one corpus across performance cores.
- **Rows come back, not ids.** You pay marshalling. `highlight()` / `snippet()` return a marked-up
  string, not `[start, end]` offsets you can feed to `<Text>` spans.
- **On disk by default.** An FTS5 table in `:memory:` is a fairer comparison and is in the
  benchmark set for that reason.

Cancellation on a new keystroke is not a differentiator either. op-sqlite exposes
`db.interrupt()` (`sqlite3_interrupt()`, documented as safe to call from another thread).

### JavaScript libraries, all of which run in React Native

This is worth clearing up, because it's a common misconception: **fuse.js is not browser-only.**
The core is plain JS with zero dependencies, and it's the most-used search library in RN by a wide
margin. Only the optional `fuse.js/worker` export is browser-only, because Web Workers are a
browser API. So fuse.js in React Native works — just single-threaded, on the JS thread. That is
one of the gaps. It is not the only one; see FTS5 above.

| Library | Weekly downloads | Matching | Match ranges | Notes |
| --- | --- | --- | --- | --- |
| [fuse.js](https://www.fusejs.io/) | ~10.9M | Bitap, typo-tolerant | Yes | The reasonable default. Our compatibility target. Optional Web Worker build, browser only. |
| [fuzzysort](https://github.com/farzher/fuzzysort) | ~7.5M | Subsequence | Yes | Excellent on small-to-mid lists. |
| [match-sorter](https://github.com/kentcdodds/match-sorter) | ~3.0M | Tiered exact → subsequence | No | Ranking-first. What Expensify's `filterArrayByMatch` is derived from. |
| [MiniSearch](https://github.com/lucaong/minisearch) | ~1.9M | Inverted index, BM25 | No | Offsets omitted on purpose to keep the index small. Highlighting re-finds terms in JS. |
| [FlexSearch](https://github.com/nextapps-de/flexsearch) | ~1.1M | Inverted index | Markup | Fast, many knobs. Worker mode is browser/Node only. |
| [Orama](https://github.com/oramasearch/orama) | ~1.1M | Inverted index, BM25, vector | Post-hoc | Full engine, larger surface. |
| [uFuzzy](https://github.com/leeoniya/uFuzzy) | ~337k | Regex-based, ordered | Yes | Very fast for its size, and its README is the standard the rest of us should be held to. |
| [microfuzz](https://github.com/Nozbe/microfuzz) | ~315k | Subsequence | Yes | Tiny, and ships React Native helpers. |

None of the JavaScript libraries above run off the JS thread in React Native. Native code can —
and FTS5 already does. The JS-only gap is real; it is not the whole gap.

### Other native attempts

[react-native-fast-trie](https://github.com/zacharyfmarion/react-native-fast-trie) is a real
C++/JSI module wrapping Tessil's HAT-trie. Prefix and exact only, synchronous so it runs on the
JS thread, no scores, no ranges. Last published January 2024, ~24 weekly downloads. The only
prior native search module we found; abandoned.

[rapid-fuzzy](https://github.com/derodero24/rapid-fuzzy) is a Rust N-API addon for **Node ≥ 22**.
No iOS or Android binary is published; its loader needs `fs` and `child_process`. It cannot run
in React Native. [FlashFuzzy](https://github.com/RafaCalRob/FlashFuzzy) is Rust via WASM, aimed at
the browser. Neither is an RN competitor. The closest architecture that actually ships on a phone
is op-sqlite.

## The name

FRQ is For Real Quick. Or freaky. Both are accepted.

## License

MIT © Jakub Steć
