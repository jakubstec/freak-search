#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "$#" -eq 0 ]]; then
  if [[ ! -d "${ROOT_DIR}/tools/fixtures/node_modules" ]]; then
    echo "==> [fixtures] install"
    npm --prefix "${ROOT_DIR}/tools/fixtures" ci
  fi
  echo "==> [fixtures] check & test"
  npm --prefix "${ROOT_DIR}/tools/fixtures" run check
  npm --prefix "${ROOT_DIR}/tools/fixtures" test
  echo "==> [api] test"
  npm --prefix "${ROOT_DIR}" test
fi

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
