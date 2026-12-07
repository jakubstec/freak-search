#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
destination=${1:-"$PWD"}
mkdir -p "$destination"
destination=$(cd "$destination" && pwd)
staging=$(mktemp -d)
trap 'rm -rf "$staging"' EXIT

# Use npm's allowlist and normal build hook, then prepare the registry README.
archive=$(npm pack --silent --pack-destination "$staging" | tail -1)
tar -xzf "$staging/$archive" -C "$staging"
cd "$staging/package"
node <<'JS'
const fs = require('node:fs');
const manifest = require('./package.json');
const { name, version } = manifest;
// The tarball already contains the compiled output. Consumers need no build hook.
delete manifest.scripts;
delete manifest.workspaces;
delete manifest.devDependencies;
delete manifest['react-native-builder-bob'];
fs.writeFileSync('package.json', JSON.stringify(manifest, null, 2) + '\n');
const readme = fs.readFileSync('README.md', 'utf8').replace(
  /\]\(((?:benchmarks|docs|example)\/[^)]+)\)/g,
  (_, file) => {
    if (!fs.existsSync(file)) throw new Error('Missing README asset: ' + file);
    return '](https://cdn.jsdelivr.net/npm/' + name + '@' + version + '/' + file + ')';
  }
);
fs.writeFileSync('README.md', readme);
JS
npm pack --ignore-scripts --pack-destination "$destination"
