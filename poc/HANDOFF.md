# PoC handoff — read this in a fresh chat

**Repo:** `frq-search` (react-native-frq-search). **Branch track:** PoC desktop → on-device (P7–P9).
**Data:** 2026-08-18. **Status:** P0–P6 desktop done; **P7 scaffolded** (Nitro + example, device build pending); P8–P9 not started.

This file is the continuation context. Do not rely on the previous chat — start here.

---

## 1. What this PoC is trying to prove

Two questions from `poc/ROADMAP.md`:

1. Is native parallel scan faster than what RN apps ship (`filter` + `includes` / fuse.js on JS thread), by enough to matter?
2. Can we write exact figures, with methodology attached?

**Not yet proven:** on-device latency (P8) or JS thread occupancy via worklets (P9). Desktop numbers **cannot** be cited as “RN is X× faster”.

---

## 2. What was built (file map)

```
poc/
  HANDOFF.md          ← this file
  ROADMAP.md          ← step list P0–P9, gates
  RESULTS.md          ← benchmark tables (updated)
  LEARNINGS.md        ← incidents during PoC (read before v1)
  CMakeLists.txt      ← cmake target (poc_test, poc_bench, poc_core)

  src/
    normalize.*       ASCII + Latin-1 fold (decision 7 scope)
    snapshot.*        blob + offsets + ids + field_norms + field_weights
    exact.*           substring scan (bytes_contains)
    bitap_core.*      fuse.js 7.5 Bitap port (indexOf pre-pass, bit-parallel, chunk 32)
    bitap.*           multi-field search + fuse_compute_score
    pool.*            thread pool (atomic cursor, fixed UAF bug)
    index.*           SnapshotStore + parallel search_fields
    util.*            timing helpers, percentile

  bench/
    main.cpp          poc_bench CLI
    corpus_io.*       minimal JSON loader for contacts

  tests/
    main.cpp + *_test.cpp   7 unit tests (all green)

  js/
    package.json        fuse.js 7.5.0
    corpus.mjs          deterministic contacts, QUERIES
    bench.mjs           JS-only baseline (P1)
    bench-demo.mjs      includes + fuse + C++ p50 table
    compare-fuse.mjs    top-20 id overlap vs fuse.js
    cpp-bench.mjs       C++ sweep helper
    node_modules/fuse.js/   (may need npm install or curl tarball)

  data/
    contacts-{1k,10k,40k,100k}.json   generated, gitignored

  build/
    poc_bench, poc_test               gitignored (compile locally)
```

**Shared C++ core** (`poc/src/`) is intended to wrap behind Nitro in P7 unchanged.

---

## 3. Architecture (short)

1. **Ingest:** `Document{id,name,email}` → normalise → contiguous `uint8_t` blob + per-field offsets.
2. **Snapshot swap:** `std::atomic_load/store` on `shared_ptr<const Snapshot>` (C++17, not `atomic<shared_ptr>`).
3. **Search:** parallel_for over **fields** (not docs); mutex merges field hits per doc.
4. **Scoring:** fuse `computeScoreSingle` — `total *= pow(fieldScore, weight * norm)` across matching fields.
5. **Matchers:**
   - `exact` — `bytes_contains` on normalised blob
   - `bitap` — `BitapSearcher` (fuse port) per field

Public PoC API (ugly, intentional): `Index::set_documents`, `Index::search(query, mode, threshold, limit, threads)`.

---

## 4. Build & run (this machine)

**CMake** may be missing; manual build worked:

```bash
cd poc
mkdir -p build

# poc_bench
clang++ -std=c++17 -O3 -Wall -I src -I bench \
  src/normalize.cpp src/snapshot.cpp src/exact.cpp src/bitap_core.cpp src/bitap.cpp \
  src/pool.cpp src/index.cpp src/util.cpp \
  bench/main.cpp bench/corpus_io.cpp \
  -o build/poc_bench -pthread

# poc_test
clang++ -std=c++17 -O3 -Wall -I src -I tests \
  src/normalize.cpp src/snapshot.cpp src/exact.cpp src/bitap_core.cpp src/bitap.cpp \
  src/pool.cpp src/index.cpp src/util.cpp \
  tests/main.cpp tests/snapshot_test.cpp tests/exact_test.cpp tests/bitap_test.cpp tests/pool_test.cpp \
  -o build/poc_test -pthread

./build/poc_test
./build/poc_bench   # no args → prints "ok"
```

**Node:** Cursor bundles node at  
`/Applications/Cursor.app/Contents/Resources/app/resources/helpers/node`  
(`npm` may be absent — fuse.js installed via `curl` tarball into `js/node_modules/fuse.js`).

```bash
cd poc/js
node bench.mjs --help
node bench-demo.mjs
node compare-fuse.mjs
```

**fuse.js** if missing:

```bash
mkdir -p poc/js/node_modules/fuse.js
curl -fsSL https://registry.npmjs.org/fuse.js/-/fuse.js-7.5.0.tgz \
  | tar -xz -C poc/js/node_modules/fuse.js --strip-components=1
```

---

## 5. Benchmark methodology

- **Corpus:** `generateContacts(n, seed=42)` — fake `id`, `name`, `email`.
- **Queries:** exact `John Smith`, typo `jhon`, prefix `joh`, two-word `john sm`, miss `zzzznotfound`.
- **fuse.js options (pinned):** `threshold: 0.6`, `ignoreLocation: true`, `ignoreDiacritics: true`, `includeMatches: false`, keys `name:1`, `email:0.5`.
- **Metrics:** p50/p95 per query, ingest ms, thread sweep 1/4 where noted.
- **Environment (desktop):** macOS 15.7.7 arm64, Apple clang 17, `-O3`. **Not a phone.**

---

## 6. Key numbers (desktop)

### Typo `jhon` — the gate query

| N | fuse.js p50 | C++ bitap p50 (1 thr) | Speedup vs fuse |
| --- | --- | --- | --- |
| 40k | ~103 ms | **~23 ms** | ~4.5× |
| 100k | ~259 ms | **~62 ms** | ~4.2× |

### Other C++ highlights @ 40k

| Query | Mode | threads | p50 |
| --- | --- | --- | --- |
| `John Smith` | exact | 1 | ~2.4 ms |
| `john sm` | bitap | 1 | ~30 ms |
| `john sm` | bitap | 4 | ~16 ms |

### Ingest

| N | blob bytes | ingest |
| --- | --- | --- |
| 40k | 1,728,370 | ~15 ms |
| 100k | 4,338,838 | ~37 ms |

### includes (not typo-tolerant, but fast)

@ 40k typo `jhon`: includes ~2.2 ms — scans without finding fuzzy matches. **Unfair** as parity baseline for typo; fair for “no fuzzy needed”.

Full tables: `poc/RESULTS.md`.

---

## 7. Gate P6 (ROADMAP) — current verdict

| Criterion | Result |
| --- | --- |
| 40k typo p50 < fuse.js | **PASS** (~23 vs ~103 ms) |
| Parallel 1→4 on typo @ 40k | **Marginal** (~23→22 ms; per-field work is small) |
| Parallel 1→4 on two-word @ 40k | **PASS** (~30→16 ms) |
| Ingest acceptable | **PASS** |
| fuse.js ranking identical | **PARTIAL** — see parity section |

**Decision:** Desktop query story is strong enough to **start P7–P8** (Nitro + on-device). Do not cite desktop % as RN performance.

---

## 8. fuse.js parity — what matches, what does not

**Matcher algorithm:** Port of fuse 7.5 `search/bitap/search.ts` + `BitapSearch` chunking in `bitap_core.cpp`.

**Scoring:** `fuse_compute_score` mirrors `computeScoreSingle` (product of `pow(score, weight*norm)`).

**Gaps:**

| Area | PoC | fuse.js 7.5 |
| --- | --- | --- |
| Diacritics | Latin-1 lookup tables in `normalize.cpp` | NFD + `stripDiacritics` |
| Top-20 order | Often differs | canonical |
| Overlap @ 2k docs (`compare-fuse.mjs`) | typo 7/20, exact 15/20, prefix 3/20 | — |

**Do not claim “drop-in replacement”** until differential tests pass on pinned options. PoC claim: **typo works + much faster on desktop**.

`node poc/js/compare-fuse.mjs` — overlap check, exit 0 if thresholds met.

---

## 9. History: prototype matcher failure (important)

First PoC Bitap used **Levenshtein sweep** over all field positions.

- @ 40k typo: **855 ms** (1 thr) vs fuse **103 ms** — gate **failed**.
- Parallelism worked (~3.6×) but could not fix a slow algorithm.

**Fix:** Rewrote to fuse Bitap → **23 ms**. Lesson: **algorithm first, threads second**. Details in `LEARNINGS.md`.

---

## 10. Bugs fixed during PoC (do not reintroduce)

1. **Thread pool UAF** — `Job` on stack; workers could outlive it → SIGSEGV (exit 139). Fixed with `finished` flag + `workers_out` wait.
2. **Data race** — per-slot hit vectors without lock → wrong hit counts. Fixed with mutex on merge (v1 should use thread-local accumulators).
3. **Weight vs threshold** — `score * weight` compared to threshold → false positives on email field. Gate on **raw** bitap score; weight only in ranking.
4. **`atomic<shared_ptr>`** — needs C++20; use `atomic_load/store` on `shared_ptr` (C++17).

All in `poc/LEARNINGS.md` with dates.

---

## 11. Tests

```bash
./poc/build/poc_test
```

| Test | What |
| --- | --- |
| snapshot_offsets_and_swap | blob layout, atomic snapshot swap |
| snapshot_memory_accounting | 100 docs |
| exact_contains_and_prefix | substring + prefix |
| bitap_typo_matches_john | `jhon` → John |
| bitap_miss_returns_nothing | `zzzznotfound` |
| pool_matches_single_thread | parallel == single hit count |
| pool_snapshot_swap_mid_query_safe | swap under load |

No CI wired yet. CMake: `enable_testing()` + `add_test` if cmake available.

---

## 12. poc_bench CLI

```bash
./build/poc_bench --corpus data/contacts-40000.json \
  --query "jhon" --mode bitap --threads 4 --iterations 30 --limit 20

# Flags:
#   --mode exact|bitap
#   --threshold 0.6
#   --threads N
#   --limit N
#   --iterations N
#   --load-only | --ingest-only
#   --print-ids        # ids= line for compare-fuse.mjs
#   --help
# No args → prints "ok" (P0 smoke)
```

---

## 13. What's NOT done (roadmap remainder)

### P7 — Nitro module (next big chunk)

- `package.json`, `nitro.json`, `nitrogen` — **done** (root package, nitrogen generated)
- HybridObject `FrqIndex` wrapping `poc/src/` — **done** (`createFrqIndex`, `setDocuments`, `search`, threads)
- `example/` one screen + Bundle Mode babel/metro — **done** (iOS template; metro patches documented in `example/README.md`)
- **Pending:** `pod install`, simulator/device run, P8 on-device numbers

### P8 — On-device latency bench

- Same corpus/queries in **release build on real device** (not simulator)
- JS includes + fuse.js + native sync HybridObject
- Fill `RESULTS.md` on-device section — **only then** the on-device % line

### P9 — Worklet dispatch + JS thread occupancy

- Bundle Mode already on from P7
- `createWorkletRuntime`, `registerCustomSerializable`
- Bench: native via worklet vs fuse/includes main-thread occupancy during keystroke burst

---

## 14. v1 context (gitignored `/backlog`)

Not in repo clone by default (`/backlog` in `.gitignore`). On disk locally:

- `backlog/decisions.md` — architecture (Nitro, blob, thread pool, fuse parity, etc.)
- `backlog/roadmap.md` — 13 PR plan for v1
- `backlog/open-questions.md` — fuse `computeScore` must be read from real source before v1 matcher PR

**After PoC:** fold still-true items from `poc/LEARNINGS.md` into backlog before v1 PR 1.

---

## 15. Suggested next session prompt

Copy-paste into a fresh chat:

```
Czytam poc/HANDOFF.md. Kontynuuj PoC od P7: minimalny modul Nitro
(HybridObject, setDocuments, search) + example app na jednej platformie.
C++ core jest w poc/src/. Wyniki desktop w poc/RESULTS.md.
Bundle Mode od pierwszego commita example (ROADMAP P7).
```

Or if staying on desktop polish first:

```
Czytam poc/HANDOFF.md. Zanim P7: NFD diacritics jak fuse, differential tests
vs fuse.js 7.5, SIMD memmem pre-pass przed Bitap. Potem bench-demo ponownie.
```

---

## 16. Commands cheat sheet

```bash
# Unit tests
poc/build/poc_test

# Full demo table (slow on 100k)
cd poc/js && node bench-demo.mjs

# fuse overlap check
cd poc/js && node compare-fuse.mjs

# Quick typo bench
poc/build/poc_bench --corpus poc/data/contacts-40000.json \
  --query jhon --mode bitap --threads 1 --iterations 30
```

---

## 17. Files to read in order (new agent)

1. `poc/HANDOFF.md` (this file)
2. `poc/ROADMAP.md` (P7–P9 scope)
3. `poc/RESULTS.md` (numbers)
4. `poc/LEARNINGS.md` (traps)
5. `poc/src/bitap_core.cpp` (matcher)
6. `backlog/decisions.md` (if available locally) — decisions 4, 5, 8, 9, 21, 22

---

*End of handoff. Previous chat context is intentionally not required.*
