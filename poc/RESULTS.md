# PoC results

**Environment (desktop):** macOS 15.7.7, arm64 (Apple Silicon). Apple clang 17.0.0, `-std=c++17 -O3`.
**Node:** v22.22.1. **Not React Native** — do not cite these numbers as on-device latency.

**Corpus:** deterministic fake contacts (`id`, `name`, `email`), seed 42. Sizes: 1k / 10k / 40k / 100k.
**fuse.js:** 7.5.0, `threshold: 0.6`, `ignoreLocation: true`, `ignoreDiacritics: true`,
`includeMatches: false`, keys `name` (1.0) + `email` (0.5).
**C++:** fuse-compatible Bitap (bit-parallel, chunk 32, `indexOf` pre-pass) + blob scan.
**Iterations:** 50 (JS table below), 30 (`bench-demo.mjs`), 20–30 (C++ sweeps).

Run the demo yourself:

```bash
cd poc/js && node bench-demo.mjs    # side-by-side p50 table
cd poc/js && node compare-fuse.mjs  # top-20 overlap vs fuse.js
```

## JS baselines (Node, desktop)

| N | Query | includes p50 | includes p95 | fuse.js p50 | fuse.js p95 |
| --- | --- | --- | --- | --- | --- |
| 1k | exact `John Smith` | 0.05 | 0.14 | 6.31 | 7.91 |
| 1k | typo `jhon` | 0.05 | 0.05 | 2.44 | 3.36 |
| 1k | prefix `joh` | 0.03 | 0.09 | 1.56 | 2.38 |
| 1k | two-word `john sm` | 0.05 | 0.05 | 4.15 | 4.45 |
| 1k | miss `zzzznotfound` | 0.05 | 0.06 | 7.18 | 8.36 |
| 10k | exact `John Smith` | 0.53 | 0.68 | 62.92 | 66.92 |
| 10k | typo `jhon` | 0.53 | 0.75 | 24.93 | 26.76 |
| 10k | prefix `joh` | 0.38 | 0.65 | 16.39 | 17.09 |
| 10k | two-word `john sm` | 0.55 | 0.97 | 42.09 | 45.27 |
| 10k | miss `zzzznotfound` | 0.51 | 0.71 | 70.55 | 73.66 |
| 40k | exact `John Smith` | 2.19 | 2.45 | 251.33 | 261.97 |
| 40k | typo `jhon` | 2.20 | 2.47 | 102.88 | 113.87 |
| 40k | prefix `joh` | 1.55 | 1.86 | 67.08 | 72.22 |
| 40k | two-word `john sm` | 2.26 | 2.71 | 168.37 | 179.82 |
| 40k | miss `zzzznotfound` | 2.03 | 2.27 | 283.87 | 292.93 |
| 100k | exact `John Smith` | 5.53 | 5.82 | 644.73 | 682.67 |
| 100k | typo `jhon` | 5.59 | 5.81 | 258.74 | 286.03 |
| 100k | prefix `joh` | 3.93 | 4.45 | 170.79 | 183.00 |
| 100k | two-word `john sm` | 5.72 | 5.91 | 432.39 | 455.96 |
| 100k | miss `zzzznotfound` | 5.18 | 5.66 | 721.99 | 776.33 |

## C++ (desktop harness) — after fuse Bitap port

| N | Query | Mode | Threads | p50 ms | p95 ms | Ingest ms |
| --- | --- | --- | --- | --- | --- | --- |
| 1k | typo `jhon` | bitap | 1 | 0.54 | — | ~1 |
| 10k | typo `jhon` | bitap | 1 | 5.58 | — | ~3 |
| 40k | `John Smith` | exact | 1 | 2.35 | — | ~15 |
| 40k | typo `jhon` | bitap | 1 | **23.0** | 26.0 | ~15 |
| 40k | typo `jhon` | bitap | 4 | 22.6 | 26.6 | ~15 |
| 40k | prefix `joh` | exact | 1 | 5.16 | — | ~15 |
| 40k | two-word `john sm` | bitap | 1 | 30.4 | — | ~15 |
| 40k | two-word `john sm` | bitap | 4 | 16.1 | — | ~15 |
| 100k | `john` (substring) | exact | 1 | 9.6 | 10.2 | ~37 |
| 100k | typo `jhon` | bitap | 1 | **61.6** | 66.5 | ~37 |

## fuse.js parity (2000 docs, top-20 overlap)

Not bit-identical order (diacritic normalisation differs from fuse NFD). Overlap check in `compare-fuse.mjs`:

| Query | fuse hits | cpp hits | overlap / 20 |
| --- | --- | --- | --- |
| exact | 20 | 20 | 15 |
| typo | 20 | 20 | 7 |
| prefix | 20 | 20 | 3 |
| two-word | 20 | 20 | 15 |
| miss | 0 | 0 | — |

Typo semantics OK for POC; **ranking parity** needs NFD diacritics + differential suite before v1 claim.

## Ingest (C++)

| N | blob bytes | ingest ms |
| --- | --- | --- |
| 40k | 1,728,370 | ~15 |
| 100k | 4,338,838 | ~37 |

## Gate check (ROADMAP P6) — **revised after Bitap port**

| Criterion | Result |
| --- | --- |
| 40k typo p50 under fuse.js | **Pass** — ~23 ms vs ~103 ms (~4.5×) |
| 40k typo p50 under includes | **Fail** — includes ~2.2 ms but **not typo-tolerant** |
| Parallel speedup typo 1→4 @ 40k | **Marginal** — ~23→22 ms (work per field is small now) |
| Parallel speedup two-word 1→4 @ 40k | **Pass** — ~30→16 ms |
| Ingest acceptable | **Pass** |
| fuse top-20 id order match | **Partial** — overlap 7/20 typo; order differs |

**Decision:** Desktop query story is strong enough to **proceed toward P7–P8** (Nitro + on-device bench).
Ranking parity remains a v1 PR requirement. On-device fair-track numbers are below — **cite the 1-thread gate row**, not the 4-thread sweep.

## On-device (P8)

**When:** 2026-08-18. **App:** `example/` fair typeahead demo (limit=20, threshold=0.6, seed 42).
**Platform:** iOS + Hermes. **Blob:** 1,728,370 B (~1.7 MB). **Ingest native:** ~17 ms.
Confirm **Release on a physical iPhone** before treating these as an on-device claim; Debug / Simulator inflate JS.

Screenshots: `poc/screenshots/`.

### Gate (cite this) — fuzzy `jhon`, 40k, 20×, 1 C++ thread

![Gate jhon 1 thread](screenshots/ios-40k-fuzzy-jhon-1thread-20x.png)

| Engine | p50 | p95 | returned |
| --- | --- | --- | --- |
| native (C++, HybridObject) | **30.6 ms** | 30.9 ms | 20 |
| fuse.js 7.5 (Hermes, JS thread) | **1749 ms** | 1796 ms | 20 |

Ingest: 16.6 ms. **fuse / native p50: 57.1×**

This is the gate row: same corpus, same Bitap contract, same top-20 cap. fuse.js is **not** in a Web Worker here — it occupies the JS thread, which is what RN apps actually ship.

### Fuzzy — all queries in track, 12×, 1 thread

![Fuzzy run all](screenshots/ios-40k-fuzzy-run-all-1thread.png)

| Query | native p50 | fuse p50 | returned | fuse/native |
| --- | --- | --- | --- | --- |
| typo `jhon` | 30.7 ms | 1608 ms | 20 / 20 | 52.4× |
| two-word `john sm` | 47.8 ms | 2953 ms | 20 / 20 | 61.8× |
| miss `zzzznotfound` | 88.4 ms | 6342 ms | 0 / 0 | 71.8× |

Miss returning 0/0 is a correctness check, not a speed claim. Native is slower on miss than on `jhon` because Bitap still scans the whole blob; fuse is slower for the same reason plus JS.

### Exact substring — `John Smith`, 12×, 1 thread

![Exact John Smith](screenshots/ios-40k-exact-john-smith.png)

| Engine | p50 | p95 | returned |
| --- | --- | --- | --- |
| native `exact` | **3.97 ms** | 5.65 ms | 20 |
| JS `filter` + `includes` | **14.0 ms** | 21.6 ms | 20 (matched 61) |

**includes / native p50: 3.5×.** Fair: both cap at 20. Layout + C++ scan beats the JS baseline when fuzzy is not needed.

### Thread sweep — fuzzy `jhon`, 20×, 4 C++ threads

![Gate jhon 4 threads](screenshots/ios-40k-fuzzy-jhon-4threads.png)

| Threads | native p50 | fuse p50 | fuse/native |
| --- | --- | --- | --- |
| 1 | **30.6 ms** | 1749 ms | 57.1× |
| 4 | **37.6 ms** | 1738 ms | 46.2× |

**Do not claim a thread-pool speedup on this gate.** Extra workers add overhead when per-field Bitap work is small. Fuse is unchanged (always JS thread). Cite the 1-thread gate row.

### What these numbers allow / forbid

**Allowed:** typo-tolerant search at 40k stays interactive in native (~31 ms) while fuse.js on Hermes is ~1.7 s; `includes` cannot find `jhon`; ingest is cheap vs many keystrokes; exact native is not slower than `includes`.

**Forbidden:** “drop-in fuse.js replacement” (ranking order still differs); “4× from C++ thread pool on gate”; mixing unlimited-hits fuse with native `limit=20`; citing Debug/Simulator as on-device Release.

## On-device P9 — JS thread occupancy (fill after burst on device)

**Scenario:** 40k corpus, typo-tolerant query, `limit=20`, `threshold=0.6`, **20× back-to-back** (no yield between iterations). Button: **JS thread burst** in demo.

Measures two metrics per path:

- **JS blocked** — time the main JS thread spends in the call (sync search = full cost; worklet = enqueue only).
- **Wall clock** — time until result is available (worklet ≈ native latency; fuse ≈ blocked).

| Path | js blocked p50 | wall p50 | returned | Notes |
| --- | --- | --- | --- | --- |
| native sync | | | 20 | Blocks JS until C++ returns |
| native worklet | | | 20 | JS enqueue only; C++ pool unchanged |
| fuse.js | | | 20 | Full Bitap on JS thread |
| includes | | | 0 | Substring — not typo-tolerant |

**Pass:** worklet `js blocked` ≪ fuse `js blocked`; worklet `wall` ≈ sync native (~31 ms from P8). Background worker dispatch keeps the UI thread idle during search.

API: `createSearchRuntime()` + `searchOnRuntime()` in library; `installWorkletsSupport()` registers Nitro HybridObject boxing (Nitro 0.31.x).
