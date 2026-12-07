# Publishing to npm

Use a supported Node version and a clean checkout of the intended release commit. The version in `package.json` determines the public package version.

```sh
npm ci
npm test -- --runInBand
npm run typecheck
npm run pack:release -- /tmp/freak-release
archive="/tmp/freak-release/react-native-freak-search-$(node -p "require('./package.json').version").tgz"
npm publish "$archive" --access public --dry-run
```

The packing command builds the JS and type declarations and resolves the registry README's media and benchmark links against files in the release. The GitHub README retains repository-relative links.

For publication, authenticate with the npm account that owns the package (or can register the name for its first release). Run `npm whoami` to confirm the account, then publish the same verified tarball with `npm publish "$archive" --access public`.
