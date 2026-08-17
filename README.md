# react-native-frq-search

Native multithreaded search for React Native — off the JS thread, so typing never stutters.

> **Status: early development.** Nothing here works yet. The architecture is designed and
> the research is done, but there is no working code, no published package and no measured
> benchmarks. Every number in the Benchmarks section below is a placeholder until it is
> filled in from a real device. Watch the repo if you want to know when that changes.

## The problem

Filtering a large list on every keystroke is one of the last places in a React Native app
where you can still reliably drop frames. The reason isn't the algorithm, it's where the
algorithm runs: on the JS thread, in the middle of everything else the JS thread has to do.

For a sense of scale, fuse.js publishes its own numbers for 100,000 documents across four
keys, measured in Chrome: **6,276 ms single-threaded.** That's not a criticism of fuse.js —
it's a well-built library and the reasonable default for most apps. It's a statement about
what interpreted single-threaded matching costs once a dataset gets large.

So people reach for workarounds. Debounce the input, so the freeze happens less often.
Memoise harder. Cap the result count. Pre-filter before searching. None of these make the
search faster — they spread the cost out or hide it.

This library moves the whole thing: the data lives in C++, the matching runs in parallel
across performance cores, and the query is dispatched from a worklet runtime so the JS thread
does nothing but hand off a string.

## What about Web Workers?

Fair question, and worth answering properly rather than hand-waving. fuse.js ships
[`FuseWorker`](https://www.fusejs.io/web-workers.html), which shards the dataset across Web
Workers and searches in parallel. Their measured result on those same 100,000 documents is
1,338 ms with 8 workers — a 4.69x speedup.

Three things follow from that, and the first one is decisive.

**Web Workers don't exist in React Native.** They're a browser API. `FuseWorker` is a genuinely
good answer for a web app and simply doesn't apply on iOS or Android. React Native's equivalent
is worklet runtimes, which is what this library uses.

**A 4.69x speedup on a 6.3 second baseline is 1.3 seconds.** Parallelism alone doesn't rescue a
per-item cost that's too high to begin with. What their workers genuinely fix is *jank* — the
main thread stays responsive — and that's worth having. What they don't fix is *latency*, and
for search-as-you-type latency is the thing you feel.

**Sharding across isolated workers costs you more than it looks.** Each worker receives its
shard through `postMessage`, which structured-clones the data, so every worker holds its own
copy — their docs note memory growing with worker count. It also breaks anything that needs
corpus-wide statistics: `FuseWorker` has to reject `useTokenSearch` outright, because each
shard would compute its own IDF and the scores would diverge from single-threaded results.

Our threads share one index in native memory, at zero copy, because that's what C++ threads
do. One copy of the data regardless of thread count, and global statistics stay correct
because there's only one corpus. That's a structural difference, not a tuning difference.

## How it works

Four ideas, in order of how much they matter.

**The data lives in C++, not JS.** You hand items over once. Internally they become one
contiguous byte buffer of normalised text plus an offset table — not 100,000 separate JS
objects scattered across the heap. Scanning memory in a straight line is something CPUs are
extremely good at, and it's most of the win.

**The index is shared across runtimes for free.** A Nitro `HybridObject` is a `shared_ptr` to
C++, and `react-native-nitro-modules` teaches `react-native-worklets` how to pass one across
a runtime boundary by boxing the pointer. So a worklet on a background thread and your React
component both reference the same native memory, with no copying and no serialisation.

**Matching is parallel, in C++.** Persistent worker threads pull chunks from a shared atomic
cursor, which load-balances naturally when some candidates are more expensive than others.
Below a size threshold the query runs inline instead, because waking a thread pool costs more
than the work saved — that threshold comes from benchmarks, not from a guess.

**Only ids cross back.** Results stay native. What returns to JS is a reusable `ArrayBuffer`
of ids and scores, allocated once and reused across queries, so a keystroke allocates nothing.

An in-flight query is cancelled when a newer one arrives, which is the common case when
someone is typing.

## Planned API

Not final, and not implemented. Shown so the shape is criticisable.

```ts
import { createIndex } from 'react-native-frq-search'

const index = createIndex(contacts, {
  getId: (c) => c.id,
  keys: ['name', { name: 'email', weight: 0.5 }],
})

const hits = index.search('jhon', { limit: 20 })
// [{ id: '42', score: 0.12, matches: [{ key: 'name', indices: [[0, 3]] }] }, ...]
```

Searching returns **ids, not documents.** You already have the documents; copying them back across
the bridge would pay exactly the cost this library exists to avoid.

Results include **match ranges**, so you can highlight matched characters without re-running the
match in JavaScript. A search library that makes you re-match on the main thread to draw highlights
hasn't really got the work off the main thread.

The default matcher is typo-tolerant and aims to be behaviour-compatible with fuse.js, so
swapping it in doesn't change which results your users see or in what order. Defaults differ in a
few places where fuse's are widely considered surprising — matches aren't penalised for appearing
late in a string, and diacritics are folded, so `jose` finds `José`. A `prefix` mode
is planned as well: tokenised matching with tiered ranking (full prefix, then word-boundary
prefix, then substring), which is cheaper and often the better fit for type-ahead over names
and contacts, where matching mid-word produces more noise than signal.

## Benchmarks

Nothing measured yet. This section exists so the methodology is committed to before any
numbers show up, which is the only way benchmark tables are worth reading.

Rules we're holding ourselves to:

- On a real device, release build. Not Node, not a simulator.
- Against `fuse.js` with matched options, and against other JS libraries that can run in the
  same app, so the comparison is like-for-like on the same hardware.
- Reporting index build time and memory alongside query time. A structure that queries fast but
  takes 300 ms to build is not fast, and hiding build cost is how index-heavy approaches flatter
  themselves.
- Reporting JS thread occupancy, because "doesn't block the JS thread" is the actual claim and
  should be measured rather than asserted.
- Scaling from 1 to N threads, so the parallel speedup is visible instead of implied.

| Records | frq-search | fuse.js |
| ------- | ---------- | ------- |
| 1,000   | —          | —       |
| 10,000  | —          | —       |
| 40,000  | —          | —       |
| 100,000 | —          | —       |

Device, OS version and exact options will be listed here when the table is filled in.

## Demo

A web demo is planned, built with React Native Web so the same code runs in a browser. It runs
on the web fallback below, so it exists to let you feel the interaction and compare ranking
behaviour — not to demonstrate native performance. Real numbers need a real device.

## Web

The same API works on the web, where it delegates to `fuse.js` itself rather than to native code.
`fuse.js` is an optional peer dependency, so native-only projects don't install it.

Be clear about what that buys you: **on the web there is no speedup.** You get fuse.js's speed,
on the main thread, because that's what it is. The point is that one codebase can ship to iOS,
Android and web without branching on platform, and the results and ranking are identical
everywhere. Native gets the parallel path; web is no worse off than if you'd used fuse.js directly.

## When not to use this

- **You have a few hundred items.** `fuse.js` is fine. A native module is not worth a build
  step for a list that fits on a screen or two.
- **You're on Expo Go.** The native path needs a custom dev client. The web fallback works, but
  it's fuse.js, so you may as well depend on fuse.js directly.
- **You only ship web.** Use `fuse.js` and its `fuse.js/worker` build. This library would add a
  layer and give you nothing.
- **You need full-text search over documents, with stemming and BM25 across fields.** That's a
  different problem. Look at MiniSearch or Orama.
- **You need CJK or Thai text.** The first version normalises ASCII plus Latin-1 and Latin
  Extended-A, which covers most European languages and not much else. Scripts without word
  boundaries need different tokenisation and aren't handled.
- **Your bottleneck isn't matching.** Worth measuring first. In a lot of apps the real cost is
  transforming and re-sorting data around the search, not the search itself.

## Alternatives

Honest survey, because there's no point pretending the field is empty.

- **[fuse.js](https://www.fusejs.io/)** — the default choice in RN, and deservedly. Bitap,
  typo-tolerant, zero dependencies, and now optional Web Worker parallelism in the browser.
  Single-threaded on the JS thread in React Native, which is the thing this library is trying
  to fix rather than a criticism of the implementation.
- **[uFuzzy](https://github.com/leeoniya/uFuzzy)** — very fast for its size, and its README is
  the standard everyone else should be held to. Different matching model, no typo tolerance.
- **[fuzzysort](https://github.com/farzher/fuzzysort)** — subsequence matching, excellent on
  small lists.
- **[@nozbe/microfuzz](https://github.com/Nozbe/microfuzz)** — tiny, and ships React Native
  helpers.
- **[MiniSearch](https://github.com/lucaong/minisearch)**,
  **[Orama](https://github.com/oramasearch/orama)** — inverted-index full-text engines. Reach
  for these if you need stemming, stop words and field-weighted BM25.
- **[rapid-fuzzy](https://github.com/derodero24/rapid-fuzzy)** and
  **[FlashFuzzy](https://github.com/RafaCalRob/FlashFuzzy)** — Rust, via napi-rs and WASM
  respectively. Fast, but aimed at Node and the browser, not React Native.

As far as we can tell there is no native search module for React Native, which is the gap
this is aimed at.

## Roadmap

**v1** — read-only index, one matcher (fuse.js-compatible), weighted multi-field keys, match ranges
for highlighting, top-K, parallel scan, worklet dispatch, benchmarks and differential tests against
fuse.js.

**v2** — `prefix` matcher, incremental `add` / `remove`, native result sorting.

**v3** — n-gram prefilter for very large corpora, an fzf-style subsequence matcher, and
possibly token search with IDF weighting.

## The name

FRQ is For Real Quick. Or freaky. Both are accepted.

## License

MIT © Jakub Steć
