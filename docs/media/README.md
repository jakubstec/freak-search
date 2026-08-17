# Media for the README

Recordings and charts referenced from the root `README.md`. Filenames are fixed so the README can
link them before they exist.

## Recordings

| File | Content | Notes for capture |
| --- | --- | --- |
| `demo-typing.gif` | Side-by-side, 100k contacts, ours vs fuse.js | One take, no cuts. Frame counter visible. Type at a realistic speed, then unrealistically fast. |
| `demo-frames.mp4` | Perf monitor while typing | Show the JS thread line staying flat. Don't crop out the spikes if there are any. |
| `demo-build.mp4` | Index build on 100k records | Cold start to first usable query, timer on screen. |
| `demo-lowend.mp4` | Same test on a cheap Android | State the device model on screen. |
| `demo-highlight.gif` | Match ranges rendered live | Prove highlighting needs no JS re-matching. |

## Charts

Generated from the benchmark harness in the example app, not drawn by hand. Export the raw numbers
next to each chart so they can be checked.

| File | Chart |
| --- | --- |
| `chart-latency-vs-size.svg` | Query latency vs corpus size, log-log |
| `chart-thread-scaling.svg` | Latency and speedup, 1 to N threads |
| `chart-latency-distribution.svg` | p50 / p95 / p99 per keystroke |
| `chart-js-occupancy.svg` | JS thread occupancy timeline while typing |
| `chart-build-memory.svg` | Index build time and peak memory vs corpus size |
| `chart-query-length.svg` | Latency vs query length, to expose Bitap chunking effects |
| `chart-devices.svg` | Flagship vs low-end, same corpus |

## Rules

- Every recording states the device and dataset size on screen or in its caption.
- Release builds only. A debug-build demo is worthless and looks dishonest when someone repeats it.
- If a run looks bad, publish it anyway and explain it. The benchmark section is the credibility of
  this project; a suspiciously clean chart costs more trust than a slow number.
