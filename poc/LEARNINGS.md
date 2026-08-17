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
- **Benchmark** — methodology mistakes, misleading numbers, what not to claim on CV
- **Process** — order of steps, what should have been parallel, dead ends

## Entries

_(none yet — fill as PoC runs)_
