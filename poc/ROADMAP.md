# PoC track — numbers first, PRs later

This branch is not v1. It exists to answer two questions as fast as possible:

1. Is a native parallel scan actually faster than what apps already do, by enough to care?
2. Can that difference be written as exact figures on a CV (XYZ), with the methodology attached?

The v1 PR list in `backlog/roadmap.md` stays the learning / publish path. We come back to it
after this branch has a results table. Do not "just merge PoC into main" — the scaffold, worklet
spike and fuse spec still have to be done properly.

## What we skip on purpose

Nitro, worklets, example app, iOS/Android, web adapter, `ready`/`isReady`, nitrogen, Bundle Mode,
SIMD, Unicode beyond ASCII + Latin-1 folding, incremental `add`/`remove`, prefix matcher, WASM.

Skipping those is the point. They are why v1 is 13 PRs.

## What we do not skip

- Unit tests on the matcher and the snapshot, so we can move fast without silent regressions.
- The same corpus and the same queries for every engine.
- Build time next to query time.
- Thread sweep 1 / 2 / 4 / (8 if the machine has them).
- Labels on every number: machine, OS, compiler, what was measured. **Desktop is not React Native.**
  A CV line that says "RN search 40× faster" from these numbers is a lie.

## Shape

Standalone C++ binary + a Node script. One corpus generator. One results file.

```
poc/
  ROADMAP.md          this file
  RESULTS.md          filled in when we have numbers (start empty)
  CMakeLists.txt
  src/                snapshot, normalize, exact, bitap, pool, bench main
  tests/              snapshot + matcher tests, run as part of the binary or ctest
  js/                 includes-baseline + fuse.js 7.5 on the same corpus
  data/               generated corpus (gitignored if large)
```

Public API of the prototype is allowed to be ugly (`search(blob, query, threads)`). The *ideas*
match v1: native owns the haystack, results are ids + scores, threads share one snapshot.

## Steps — stop when RESULTS.md has a table

### P0 — Harness (hour 1)

CMake, C++17, a `poc_test` target that fails if `1 == 0`, a `poc_bench` target that prints
"ok". Node `package.json` with `fuse.js@7.5.0` only.

Done when: `cmake --build` and `node js/bench.mjs --help` both work.

### P1 — Corpus and the JS baselines (hours 1–2)

Generate N fake contacts (`id`, `name`, `email`) at 1k / 10k / 40k / 100k, deterministic seed.
Queries: exact name, typo (`jhon` / `john`), prefix, two-word, a miss that should return nothing.

Run two JS engines on that data, in Node, same machine:

- **`filter` + `includes`** — what most apps actually ship.
- **fuse.js 7.5** with options pinned to ours (`ignoreLocation: true`, `ignoreDiacritics: true`,
  `includeMatches: false` for the timing run, `threshold: 0.6`).

Write the JS numbers into `RESULTS.md` immediately. Even before C++ exists, the CV can say
"measured the default" — but the interesting line needs the C++ column.

Done when: `RESULTS.md` has a JS-only table with device and options stated.

### P2 — Snapshot (hours 2–3)

Contiguous `uint8_t` blob, offsets, ids, field ids. ASCII + Latin-1/Ext-A fold, same scope as
decision 7. `setDocuments` rebuilds and swaps a `shared_ptr`. Tests: offsets point at the right
bytes, swap keeps a held snapshot alive, memory accounting is sane.

Done when: tests pass; bench can load 40k and print `count` + `bytes`.

### P3 — Exact scan, one thread (hours 3–4)

Substring / prefix over the blob. First C++ query numbers vs `includes`. This is the "does
layout matter" check. If we are not clearly faster than `includes` on 40k *single-threaded*,
parallelism will not save the story and we stop to look at why (ingest? allocation per hit?).

Done when: `RESULTS.md` has a C++ exact / 1-thread column.

### P4 — Thread pool (hours 4–6)

Persistent workers, atomic cursor, per-worker scratch, inline below a hardcoded threshold
(tune later). Tests: same hits as 1-thread, snapshot swap mid-query does not crash, 1-thread
path still exists.

Done when: table has 1 / 2 / 4 threads at 40k and 100k. This is the concurrency CV line.

### P5 — Bitap, good enough to face fuse.js (hours 6–10)

Not full fuse parity. Enough that a typo query returns the same *top ids* as fuse.js on the
synthetic corpus, under pinned options. Chunking at 32, `indexOf` pre-pass, threshold gate.
Differential tests on random strings — if they fail, we either fix or we label the C++ column
"exact + typo prototype, not fuse-compatible".

Do **not** spend the night on field-length norm edge cases. A honest "prototype Bitap" beats
a late, wrong "drop-in".

Done when: typo query column exists vs fuse.js, and tests lock the cases we claim.

### P6 — Ingest timing + write-up (hour 10–11)

Clock `setDocuments` separately from `search`. If ingest dominates, write that down — it is
decision 28 as a number, and it belongs on the CV as judgment, not as a hide.

Fill `RESULTS.md`: machine, compiler, flags (`-O3`, release), corpus recipe, query list,
p50/p95, thread sweep, ingest. Four rows (1k/10k/40k/100k) × engines (`includes`, fuse.js,
C++ exact, C++ Bitap) × thread counts.

**Stop.** That is the PoC. No Nitro until someone looks at the table and still wants v1.

## Pass / fail for "does the project make sense"

Not a single number. A pattern:

- At 1k, C++ may lose or tie. That is fine; README already says don't use it there.
- At 40k, query p50 should be *clearly* under fuse.js and under `includes` on this machine,
  or we have no query-side story.
- Parallel speedup 1→4 should be visible (not 1.05×). If it is not, the pool or the chunking
  is wrong; fix before claiming concurrency.
- Ingest must be reported. A 2 ms query after a 200 ms copy is a different product.

If query wins and ingest is acceptable for a "load once, type many times" app, v1 is worth
the 13 PRs. If only ingest is the story, we are in FTS5 / "don't copy" territory and the
README already says so.

## CV lines this track is allowed to support

After `RESULTS.md` is filled, XYZ may cite those figures **as a desktop C++ prototype vs
Node fuse.js / includes**. It may not cite them as React Native, off-the-JS-thread, or
on-device. The RN sentence waits for roadmap PR 10.

## Review on this branch

No PR split. Commit when a step's tests are green. After P4 and after P6, stop and read the
diff as if it were someone else's: correctness of the cursor, lifetime of the snapshot,
whether the bench measures the query or the print. Do not "review" by adding features.
