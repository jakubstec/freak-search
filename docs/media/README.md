# Search comparison recordings

Both animations show real calls on an iPhone 17 Pro simulator in Release. The demos use the example's 40,000 contacts, search name and email with a limit of 20, and display up to four results. Each pair of clips was recorded sequentially, then cropped and placed side by side at normal playback speed.

- **Plain JS loop and native worklet** replay `j`, `joh`, `john`, `jhon`. The JS loop checks lowercased fields with `includes()` and stops after 20 matches.
- **fuse.js and native worklet** replay `j`, `jh`, `jho`, `jhon`. Both paths perform fuzzy matching.

The timers show individual calls in the running app. The independent 21-sample benchmarks are linked in the [project README](../../README.md).
