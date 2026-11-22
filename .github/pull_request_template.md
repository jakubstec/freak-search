## Summary

<!-- What changed and why -->

## Scope

- 

### Out of scope

- 

## Size

- Hand-written lines (`git diff --stat main...`): 
- Generated / scaffold / lockfile commits (if any): 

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

- [ ] Scope matches the single change described above (`< 500` hand-written lines)
- [ ] Generated or scaffolded files are isolated in dedicated commits and regenerate with an empty diff
- [ ] C++ targets pass `ASan + UBSan` (and `TSan` when touching threads or `Snapshot` lifetime)
- [ ] Differential fixtures against `fuse.js` pass where applicable
