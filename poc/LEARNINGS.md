# PoC learnings — read this before v1 PRs

Written **during** the PoC branch (`poc/benchmark`), not after. Every time something costs
more than 30 minutes, breaks assumptions, or would change how we'd write a v1 PR — log it
here immediately. The v1 roadmap in `backlog/roadmap.md` is the plan; this file is what the
plan got wrong.

Do not polish prose. Bullets, timestamps, copy-paste errors, exact versions. Future-you is
tired and will not re-derive this from git history.

## How to log an entry

```markdown
### YYYY-MM-DD — short title (P7, Bundle Mode, Bitap chunk N, …)

**Stuck on:** what actually blocked you (one sentence).
**Root cause:** why (not the symptom).
**Fix / workaround:** what worked.
**Cost:** ~how long.
**Carry to v1:** which PR or decision to update; what to do differently.
**Verified?** yes / no / UNVERIFIED
```

If it is a **win** (something surprisingly fast, a number worth keeping, a pattern that
worked), same template — skip "Stuck on", use **Worked because:** instead.

## Categories (tag entries mentally)

- **Toolchain** — Xcode, NDK, CMake, nitrogen, metro, Bundle Mode patches
- **Nitro / bridge** — HybridObject, JSI, ingest, ArrayBuffer, boxing across runtimes
- **Worklets** — Worker Runtime, Legacy vs Bundle, main-thread occupancy measurement
- **Algorithm** — Bitap, normalisation, chunking, differential vs fuse.js
- **Concurrency** — thread pool, atomic cursor, TSan, snapshot swap mid-query
- **Benchmark** — methodology mistakes, misleading numbers, what not to claim without a method
- **Process** — order of steps, what should have been parallel, dead ends

## Entries

### 2026-08-18 — Nitro 0.31.10: manual worklets boxing (P9, Nitro / bridge)

**Stuck on:** `installWorkletsSupport()` not in shipped nitro-modules 0.31.10.
**Root cause:** HybridObject boxing for worklets landed on Nitro main after 0.31.10 tag.
**Fix / workaround:** `src/installWorkletsSupport.ts` in library — `registerCustomSerializable` with `NitroModules.box` / `unbox`, called from `src/index.ts` on import.
**Cost:** ~15 min.
**Carry to v1:** Re-check after Nitro upgrade; drop duplicate if upstream calls it automatically.
**Verified?** code yes, device UNVERIFIED

### 2026-08-18 — No cmake on dev machine; Cursor node without npm (P0, Toolchain)

**Stuck on:** `cmake --build` and `npm install` both unavailable in the agent environment.
**Root cause:** cmake not installed; PATH has Cursor bundled node but no npm/homebrew node.
**Fix / workaround:** Compiled with `clang++ -std=c++17 -O3` directly into `poc/build/`.
Downloaded fuse.js 7.5.0 tarball into `poc/js/node_modules/fuse.js` via curl.
**Cost:** ~45 min discovery + workaround.
**Carry to v1:** Document cmake + node as PoC prerequisites in README or a `poc/README` one-liner.
Add a `poc/build.sh` that invokes cmake when present, falls back to clang++.
**Verified?** yes

### 2026-08-18 — atomic<shared_ptr> needs C++20 (P2, Concurrency)

**Stuck on:** compile error: `std::atomic<std::shared_ptr<const Snapshot>>` not trivially copyable.
**Root cause:** `std::atomic<shared_ptr>` is C++20; roadmap says C++17.
**Fix / workaround:** `std::shared_ptr<const Snapshot> snapshot_` + `std::atomic_store_explicit` /
`std::atomic_load_explicit` (libc++ C++17).
**Cost:** ~15 min.
**Carry to v1:** Keep C++17 baseline; do not assume `atomic<shared_ptr>` until standard bump.
**Verified?** yes

### 2026-08-18 — Field weight must not gate threshold (P5, Algorithm)

**Stuck on:** `zzzznotfound` returned hits; fuse.js returns none.
**Root cause:** Compared `raw_score * field_weight` (0.5 for email) against threshold 0.6.
A non-match raw score 1.0 × 0.5 = 0.5 incorrectly passes.
**Fix / workaround:** Gate on raw score; apply weight only for ranking.
**Cost:** ~20 min.
**Carry to v1:** fuse.js compatibility spec must spell out weight vs threshold separately.
**Verified?** yes (fuse miss=0, unit tests green)

### 2026-08-18 — Thread pool stack Job use-after-free (P4, Concurrency)

**Stuck on:** `poc_bench` SIGSEGV (exit 139) with `--threads 4`.
**Root cause:** `Job` allocated on `parallel_for` stack; main thread returned and destroyed it
while workers still held raw `Job*` in inner loop.
**Fix / workaround:** `finished` flag + `workers_out` counter; main waits until all workers exit
inner loop before clearing `active_job_`.
**Cost:** ~40 min (segfault + fix + retest).
**Carry to v1:** PR for thread pool needs TSan CI or stress test with 4+ threads before merge.
Never point worker threads at stack-owned job structs.
**Verified?** yes (4-thread exact + bitap stable after fix)

### 2026-08-18 — Per-slot hit vectors without lock = data race (P4, Concurrency)

**Stuck on:** parallel vs single-thread hit counts diverged in tests.
**Root cause:** `per_worker[fi % slots].push_back` from multiple threads same slot.
**Fix / workaround:** mutex around `all_hits.push_back` in `search_fields`.
**Cost:** ~15 min.
**Carry to v1:** Prefer thread-local accumulators + merge, or fixed chunk per worker — mutex on
hot path is PoC-only.
**Verified?** yes

### 2026-08-18 — Prototype Bitap (Levenshtein sweep) loses to fuse.js (P5, Algorithm, Benchmark)

**Worked because:** parallelism is real — typo `jhon` at 40k: 855 ms (1 thread) → 235 ms (4 threads), ~3.6×.

**Stuck on:** desktop gate requires beating fuse at 40k; prototype is ~8× slower single-threaded.

**Root cause:** PoC matcher runs O(fields × positions × len²) Levenshtein windows per query.
fuse.js uses real Bitap + `indexOf` pre-pass; our prototype skipped that inner loop.

**Numbers (40k, typo `jhon`, ms p50):** includes 2.2, fuse.js 103, C++ prototype 855 (1 thr), 235 (4 thr).

**Exact scan:** marginal — `John Smith` exact 2.4 ms vs includes 2.2 ms; broad `john` at 100k
9.4 ms vs includes 5.6 ms. Layout helps ingest (15 ms / 40k) but not enough alone.

**Fix / workaround:** None in PoC — label column "prototype" in RESULTS.md; **do not start P7–P8**.

**Cost:** ~2 h algorithm + bench iteration.

**Carry to v1:** Matcher PR must implement fuse Bitap (chunk=32, indexOf pre-pass, proper scoring)
*before* claiming published numbers. SIMD `memmem` pre-pass is required (decision 9), not optional.
Consider differential tests against fuse.js npm in CI, not just hand-picked strings.

**Verified?** yes

### 2026-08-18 — fuse Bitap port unlocks desktop gate (P5, Algorithm, Benchmark)

**Worked because:** replaced Levenshtein-sweep prototype with port of fuse.js `search/bitap/search.ts`
(`bitap_core.cpp`: `indexOf` pre-pass, bit-parallel mask, chunk 32, `fuse_compute_score` for multi-field).

**Numbers @ 40k typo `jhon` p50:** fuse.js ~103 ms → C++ **~23 ms** (~4.5×). @ 100k typo **~62 ms** vs fuse ~259 ms.

**Parity:** `compare-fuse.mjs` on 2k docs — typo top-20 **overlap 7/20**, order not identical.
Diacritics: we use Latin-1 tables; fuse uses NFD `stripDiacritics`. v1 needs NFD or pinned differential tests.

**Carry to v1:** keep `bitap_core` as matcher spine; add SIMD `memmem` pre-pass before Bitap per decision 9;
full differential tests in CI; do not ship “drop-in” until order matches on pinned fuse options.

**Verified?** yes (bench-demo + compare-fuse 2026-08-18)

### 2026-08-18 — Ingest is cheap; copy story holds (P6, Benchmark)

**Worked because:** `setDocuments` 40k → ~15 ms, 100k → ~37 ms for ~1.7 MB / 4.3 MB blobs.
Rebuild + normalize + memcpy is not the bottleneck for "load once, type many times".

**Carry to v1:** Still report ingest beside query in every bench table. Bridge copy (JS→C++) is
separate cost not measured here — decision 28 still applies for RN.

**Verified?** yes

### 2026-08-18 — P7 Nitro scaffold; nitrogen autolink registration empty (P7, Nitro / bridge)

**Stuck on:** `nitrogen` generated `FrqSearchOnLoad.cpp` without `registerHybridObjectConstructor` despite `autolinking` in `nitro.json`.
**Root cause:** nitrogen 0.31.10 left registration block empty for C++-only `FrqIndex`.
**Fix / workaround:** Manual `cpp/register_hybrids.cpp` + `ios/FrqSearchRegistration.mm` (+ Android `cpp-adapter.cpp`).
**Cost:** ~30 min.
**Carry to v1:** Re-check autolinking after nitrogen upgrade.
**Verified?** codegen yes, device build UNVERIFIED

### 2026-08-18 — No system npm; Cursor node only (P7, Toolchain)

**Stuck on:** RN `init` fails — `spawn npm ENOENT`.
**Root cause:** Cursor bundles `node` but not `npm`.
**Fix / workaround:** `node /tmp/package/bin/npm-cli.js install` at repo root; example native dirs copied from `@react-native-community/template@0.85.3`.
**Cost:** ~45 min.
**Carry to v1:** Document node+npm prerequisite.
**Verified?** yes (root `npm install` + nitrogen)
