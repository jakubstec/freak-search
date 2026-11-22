## Summary

<!-- What changed and why -->

## Scope

- 

### Out of scope

- 

## How to Test

<!-- Exact, reproducible commands and expected output -->

1. Build and run checks:
   ```sh
   ./scripts/check.sh
   ```
   Expected:

2. Targeted verification for this change:
   ```sh
   
   ```
   Expected:

## Checklist

- [ ] Generated or scaffolded files (if any) are isolated in dedicated commits and regenerate with an empty diff
- [ ] C++ targets pass `ASan + UBSan` (and `TSan` when touching threads or `Snapshot` lifetime)
- [ ] Differential fixtures against `fuse.js` pass where applicable
