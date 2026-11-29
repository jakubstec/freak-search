#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}/cpp"

if [[ "$#" -gt 0 ]]; then
  PRESETS=("$@")
else
  PRESETS=(debug-asan debug-tsan release)
fi

for preset in "${PRESETS[@]}"; do
  echo "==> [${preset}] configure"
  cmake --preset "${preset}"
  echo "==> [${preset}] build"
  cmake --build --preset "${preset}" --parallel
  echo "==> [${preset}] test"
  ctest --preset "${preset}"
done
