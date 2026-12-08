# Mobile UI flows

Build and install the example app (`freaksearch.example`) on an iOS simulator or Android emulator. A Debug build needs its Metro server running. With Maestro CLI on your path, run the suite from the repository root, replacing the device ID with the simulator UDID or the emulator serial:

```sh
maestro --device "$DEVICE_ID" test example/qa/maestro
```

The directory flow checks ranked name matches, accent folding, email search, empty results and switching collections with an active query. The lifecycle flow sends the app to the background and returns to the same search, then opens the directory again after visiting the benchmark screen. The search flow exercises edits and tab navigation on the 40,000-contact screen.

The **Orders** tab has 3,200 field-service orders. To try it manually, search for `Denver Smith`, open the Denver work order and return to the list. The catalog uses a matching threshold of 0.4 so that both `John Smith` and `Jhn Smith` find the two orders for that customer name. The filters narrow the ranked results by job status. **Async refresh** submits two competing replacements, and **Simulate error** exercises a failed data refresh. The UI shows whether a replacement was published and lets you search the retained collection.

To run just the work-order scenario:

```sh
maestro --device "$DEVICE_ID" test example/qa/maestro/orders.yaml
```

# Search lifecycle on an iOS simulator

From the repository root, install the example's iOS pods and boot an iOS simulator. Pass its UDID as the destination. The commands below build the normal Release binary in a temporary directory, then install a separate copy with a test entry point.

```sh
cd example
printf "Simulator UDID: "
read -r simulator
work=$(mktemp -d)
xcodebuild -workspace ios/FreakSearchExample.xcworkspace -scheme FreakSearchExample \
  -configuration Release -destination "id=$simulator" -derivedDataPath "$work/build" build
app="$work/FreakSearchExample.app"
cp -R "$work/build/Build/Products/Release-iphonesimulator/FreakSearchExample.app" "$app"
../node_modules/.bin/react-native bundle --platform ios --entry-file qa/searchLifecycle.js \
  --dev false --bundle-output "$app/main.jsbundle"
/usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier freaksearch.gatec' "$app/Info.plist"
codesign --force --sign - "$app"
xcrun simctl install "$simulator" "$app"
xcrun simctl spawn "$simulator" log stream --level info \
  --predicate 'subsystem == "com.facebook.react.log" AND composedMessage CONTAINS "SEARCH_QA"' \
  > "$work/search.log" &
stream=$!
sleep 1
run=$(xcrun simctl launch --terminate-running-process "$simulator" freaksearch.gatec)
pid=${run##* }
(while ps -p "$pid" -o rss=; do sleep 1; done) > "$work/rss-kib" &
monitor=$!
tail -f "$work/search.log"
```

Look for `SEARCH_QA PASS` after step 100. Interrupt `tail`, then run `kill "$stream" "$monitor"` to stop the log stream. A missing PASS after two minutes or a process crash is a failure.

Each cycle mounts the public search hook with 40,000 contacts, waits for its result IDs to match the web oracle, and unmounts. The final cycle issues 100 query changes through the hook at five-millisecond intervals. The entry point also compares IDs, scores, and match ranges on a separate fixture with tied scores. The test drives the hook directly and does not synthesize keyboard events.


After PASS, inspect native worker stacks and resident memory on the simulator host.

```sh
sample "$pid" 1 -file "$work/threads.txt"
awk '/^Call graph:/ { stacks=1 } /Total number in stack/ { stacks=0 } stacks && /freak::ThreadPool::worker_loop/ { n++ } END { print n+0 }' "$work/threads.txt"
cat "$work/rss-kib"
```

All 50 hook-owned thread pools should be gone. The separate parity check creates one short-lived index that can survive until Hermes garbage collection. A post-run sample with multiple pools' worth of idle workers indicates retained native indexes. Compare resident memory after warm-up and after the last unmount as a supporting measurement. Allocator caches and the JavaScript heap can retain pages even after the underlying indexes are destroyed.

## Compare a JS substring loop, native worklet and fuse.js

With the example pods installed and an iOS simulator booted, run these commands from the repository root. Set `simulator` to its UDID. This builds the comparison entry point separately and installs it as the example app on that simulator.

```sh
work=$(mktemp -d)
xcodebuild -workspace example/ios/FreakSearchExample.xcworkspace -scheme FreakSearchExample \
  -configuration Release -destination "id=$simulator" -derivedDataPath "$work" \
  ENTRY_FILE=qa/compareSearch.js build
xcrun simctl install "$simulator" "$work/Build/Products/Release-iphonesimulator/FreakSearchExample.app"
xcrun simctl spawn "$simulator" log stream --level info \
  --predicate 'subsystem == "com.facebook.react.log" AND composedMessage CONTAINS "SEARCH_COMPARE"' \
  > "$work/comparison.log" &
stream=$!
sleep 1
xcrun simctl launch --terminate-running-process "$simulator" freaksearch.example
```

When the app displays **Finished**, stop the stream with `kill "$stream"`. The log contains metadata and six summaries with raw samples, one for each engine and query. Reinstall the normal example build to return to the Search and Bench tabs.
