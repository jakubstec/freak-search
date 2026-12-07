# Working with react-native-freak-search

For integration, start with the [installation and platform requirements](README.md#integration-and-platform-support) and [search-as-you-type example](README.md#search-as-you-type). Import from `react-native-freak-search`. Use `useSearch` for interactive lists and `createIndex` for synchronous queries. Native Expo apps require a custom development build.

## Find the implementation

| Task | Start here |
| --- | --- |
| Check public exports and result types | `src/index.ts`, `src/createIndex.ts` |
| Trace query cancellation and React lifecycle | `src/useSearch.ts`, `src/searchGeneration.ts`, `src/workletRuntime.ts` |
| Inspect the web implementation | `src/engine.web.ts`, `src/webIndex.ts`, `src/useSearch.web.ts` |
| Change native matching or ranking | `cpp/src/`, `cpp/include/`, `cpp/tests/` |
| Change the native interface | `src/FreakIndex.nitro.ts`, `cpp/nitro/`. Regenerate bindings with `npm run nitrogen`. |
| Exercise the app on a device | `example/src/`, [mobile test instructions](example/qa/README.md) |

Keep scores in double precision and break ties by input order. Match ranges use inclusive UTF-16 offsets in the original field. Check native and web results when changing shared search behavior.

## Verify a change

From the repository root, install dependencies with `npm ci`. Run `npm run typecheck` for the TypeScript API and `npm test` for the JavaScript suite. Run `./scripts/check.sh` for differential fixtures, JavaScript tests and the C++ sanitizer and Release builds. For changes to mobile interaction, run the relevant Maestro flows against an installed example app.
