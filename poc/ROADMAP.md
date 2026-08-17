# PoC track — numbers first, PRs later

This branch is not v1. It exists to answer two questions as fast as possible:

1. Is a native parallel scan actually faster than what apps already do, by enough to care?
2. Can that difference be written as exact figures on a CV (XYZ), with the methodology attached?

The v1 PR list in `backlog/roadmap.md` stays the learning / publish path. We come back to it
after this branch has a results table. Do not "just merge PoC into main" — the scaffold, worklet
spike and fuse spec still have to be done properly.

## What we skip on purpose

Web adapter, `ready`/`isReady`, Bundle Mode, SIMD, Unicode beyond ASCII + Latin-1 folding,
incremental `add`/`remove`, prefix matcher, WASM, fuse.js full parity, the 13-PR review process.

Worklets stay **out of P7** so the first native build has one moving part. They are **in P9**
right after on-device latency works — that is the CV line about concurrency and the JS thread,
not an optional v1 luxury.

Nitro + a one-screen example app are **in** this track (P7–P8). They are not free — that is
most of v1 PR 1 — but they are what makes an on-device % claim legal.

## What we do not skip

- Unit tests on the matcher and the snapshot, so we can move fast without silent regressions.
- The same corpus and the same queries for every engine.
- Build time next to query time.
- Thread sweep 1 / 2 / 4 / (8 if the machine has them).
- Labels on every number: machine, OS, compiler, what was measured. **Desktop is not React Native.**
  A CV line that says "RN search 40× faster" from these numbers is a lie.

## Shape

Two stages, same C++ core:

1. **Desktop** (P0–P6): standalone binary + Node baselines. Hours. Tells us if the algorithm wins.
2. **On-device** (P7–P8): that core behind a minimal Nitro HybridObject, one example screen.
   Days, not hours. Toolchain, `nitrogen`, iOS and/or Android, a release build on a phone.
   This is the only stage whose numbers may say "on-device".

```
poc/
  ROADMAP.md          this file
  RESULTS.md          desktop table, then an on-device section
  CMakeLists.txt      desktop harness
  src/                snapshot, normalize, exact, bitap, pool — shared with the module
  tests/
  js/                 Node includes + fuse.js 7.5
  data/
example/              one-screen RN app (P7+): type a query, run the bench, show ms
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

**Gate, not a stop.** If the desktop table does not show a clear query win at 40k, do not
spend P7–P8 yet — Nitro will not make a slow scan fast. If it does, continue. Those desktop
rows stay in `RESULTS.md` labeled as desktop.

### P7 — Nitro module, thinnest possible (about a day, often more)

`package.json`, `nitro.json` (C++ on both platforms), `nitrogen`, the HybridObject wrapping
the same `src/` (setDocuments, search, thread count). Trivial `example/` that builds on
**one** platform first (iOS if that is what is in your hands). Sync calls from JS for now —
no `useSearch` hook polish, no web, no published API surface.

**Bundle Mode from the first example app commit:** `babel.config.js`, `metro.config.js`, and
version-matched patches to `metro` and `metro-runtime` per the worklets docs. One config path;
do not start on Legacy Eval and switch later.

Bundle Mode does **not** make C++ search faster. It lets the worklet see the full JS bundle.
Our hot path is one synchronous native call — latency wins come from the blob + thread pool.
We still default to Bundle Mode so P9 does not redo metro setup.

This is v1 PR 1 done sloppily on purpose. The failure mode is usually the toolchain, not the
matcher.

Done when: example launches on a simulator *and* a real device; JS can `setDocuments` +
`search` and get ids back; Bundle Mode config is already in place (worklet smoke test in P9).

### P8 — On-device latency bench (half day once P7 works)

Same corpus recipe and queries as P1. Three engines in the **same app, release build**:

- JS `filter` + `includes` (Hermes, JS thread)
- fuse.js 7.5 (Hermes, JS thread)
- our HybridObject called **synchronously from JS** (C++ pool still runs off-thread internally)

Screen: pick N, run, show p50/p95, ingest, thread sweep. Copy rows into `RESULTS.md` with
**device model, OS, release**. Simulator numbers do not count.

Done when: the on-device **latency** section of `RESULTS.md` is filled. That is the CV % line
vs fuse.js / includes.

### P9 — Worklet dispatch + JS thread occupancy (same day or next, after P8)

Bundle Mode is already on from P7 — do not reconfigure metro here. `createWorkletRuntime`
once, pass the HybridObject in (Nitro `registerCustomSerializable`), call `search` from the
worker. The worklet body stays minimal: no imports beyond what Bundle Mode needs to reach
the HybridObject handle.

If HybridObject boxing fails across the runtime boundary, stop and fix; that is exactly why
this step exists.

Bench screen adds two columns:

- **Native via worklet** — same queries, same N; query latency should match P8 (the work is
  in C++ either way).
- **JS thread time blocked** during a burst of keystrokes (e.g. 20 queries back-to-back):
  fuse.js vs includes vs our sync path vs our worklet path. This is the metric fuse cannot
  match on RN. Report p50/p95 of *main-thread* occupancy, not just wall-clock search time.

Done when: `RESULTS.md` has a row showing our worklet path keeps the JS thread near idle while
fuse.js does not. **Then** stop this branch; v1 PRs add spec, web, and polish.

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

- After P8: on-device **latency**, release, vs fuse.js and `includes`. Device model required.
- After P9: on-device **JS thread occupancy** during search — the line that separates "fast
  matcher" from "typing does not stutter". May cite worklet dispatch and Worker Runtime.
  Do not mix desktop and device tables.

## Review on this branch

No PR split. Commit when a step's tests are green. After P4, P6, P8 and P9, stop and read the
diff as if it were someone else's.

## Learnings log — mandatory, not optional

While implementing P0–P9, append to **`poc/LEARNINGS.md`** every time:

- something takes >30 min to unblock,
- an assumption from `backlog/decisions.md` or this roadmap turns out wrong,
- a toolchain step is non-obvious (exact package versions, patch hunks, env vars),
- a benchmark number would be misleading if copied to the README or CV,
- you find a shortcut v1 should use or a trap v1 should avoid.

One entry per incident, same day. Template is in that file.

**Before starting v1 PR 1 on `main`:** read `poc/LEARNINGS.md` top to bottom and fold anything
still true into `backlog/decisions.md`, `backlog/open-questions.md`, or the relevant PR scope
in `backlog/roadmap.md`. Do not rediscover the same metro patch or ingest trap in a "proper"
PR review cycle.
