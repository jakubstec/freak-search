# Frq Search Example (P7)

Minimal React Native app for on-device bench (P8). Bundle Mode is enabled from the first commit.

## Demo (nagranie)

Zobacz **[poc/DEMO.md](../poc/DEMO.md)** — Release na iPhone, gate query, co wpisać do RESULTS.md.

## Prerequisites

- Xcode + CocoaPods (iOS). **Full Xcode.app** is required — Command Line Tools alone are not enough (`xcodebuild` fails). If Xcode is installed but CLI still errors:

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
sudo xcodebuild -license accept   # once, if prompted
xcode-select -p                   # should print .../Xcode.app/Contents/Developer
```

- **Ruby >= 3.2** (not macOS system Ruby 2.6). Homebrew: `brew install ruby`, then:

```bash
export PATH="/opt/homebrew/opt/ruby/bin:$PATH"
ruby -v   # should be 3.x or 4.x, not 2.6.10
```

- Repo root: `npm install` (library + nitrogen)
- Example: `npm install` in this directory

## Metro Bundle Mode patches

`example/patches/` ships version-matched `patch-package` patches for `metro@0.84.4` and `metro-runtime@0.84.4` (required for worklets Bundle Mode). They are applied automatically on `npm install` via `postinstall`.

If you upgrade Metro, copy matching patches from the [worklets bundleMode patches](https://github.com/software-mansion/react-native-reanimated/tree/main/packages/react-native-worklets/bundleMode/patches) and rename them accordingly.

## iOS (first platform for PoC)

```bash
export PATH="/opt/homebrew/opt/ruby/bin:$PATH"   # skip if ruby -v is already >= 3.2

cd example
npm install
cd ios && bundle install && bundle exec pod install && cd ..
npm run ios
```

The app links `react-native-frq-search` from `file:..` (Nitro + `poc/src` C++ core).

## Screen

One scroll view: pick **track** (fuzzy vs exact), corpus size, thread count (1/2/4 chips), query, run benchmark or use **live native typeahead**. Results show p50/p95 + returned hits — same recipe as `poc/js/corpus.mjs`, fair `limit=20`.

## Android

Template is present; wire-up mirrors iOS after P8. Focus PoC gate on iOS device + release build first.
