# Search comparison recording

The animation in the main README uses two excerpts from a Release build on an iPhone 17 Pro simulator. The demo builds both indexes from the example's 40,000 contacts and searches name and email with a limit of 20. It shows the first four returned contacts and the measured time for each call.

The simulator ran the fuse.js sequence first and the native worklet sequence second. The excerpts were cropped, placed side by side and encoded at 12 frames per second. The timers come from the running app. The separate 21-query benchmark and its raw samples are linked in the [project README](../../README.md).
