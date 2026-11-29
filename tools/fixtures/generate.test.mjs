import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import Fuse from 'fuse.js';
import {
  FIXTURES_DIR,
  buildBitapFixture,
  buildNormalizeFixture,
  fuseNormalize,
  renderAllFixtures,
} from './generate.mjs';
import { TABLES_HEADER_PATH, renderNormalizeTablesHeader } from './generate-tables.mjs';

test('pins exact fuse.js 7.5.0 without range prefix', () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['fuse.js'], '7.5.0');
  assert.equal(Fuse.version, '7.5.0');
});

test('produces byte-identical valid JSON across runs and matches committed files', () => {
  const first = renderAllFixtures();
  const second = renderAllFixtures();

  assert.equal(first['normalize.json'], second['normalize.json']);
  assert.equal(first['bitap.json'], second['bitap.json']);

  assert.deepEqual(JSON.parse(first['normalize.json']), buildNormalizeFixture());
  assert.deepEqual(JSON.parse(first['bitap.json']), buildBitapFixture());

  for (const [name, content] of Object.entries(first)) {
    const onDisk = readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
    assert.equal(onDisk, content, `${name} on disk differs from generator output`);
  }
});

test('covers U+0000..U+017F and U+0300..U+036F across all 4 option combinations', () => {
  const norm = buildNormalizeFixture();
  assert.equal(norm.combinations.length, 4);
  for (const combo of norm.combinations) {
    assert.equal(combo.codePoints.length, 0x0180 + 0x0070);
  }

  const defaultCombo = norm.combinations[0];
  assert.deepEqual(defaultCombo.options, { isCaseSensitive: false, ignoreDiacritics: true });
  assert.deepEqual(defaultCombo.codePoints[0x00df].utf16, [115, 115]); // ß -> ss
  assert.deepEqual(defaultCombo.codePoints[0x0142].utf16, [108]); // ł -> l
  assert.deepEqual(defaultCombo.codePoints[0x00c6].utf16, [230]); // Æ -> æ (not folded to ae)
  assert.deepEqual(defaultCombo.codePoints[0x0180].utf16, []); // U+0300 combining stripped
});

test('covers single-chunk, match-range, and multi-chunk bitap slices cleanly', () => {
  const { cases } = buildBitapFixture();
  assert.ok(cases.length >= 60);

  const singleChunkScoreSlice = cases.filter((c) => {
    const normPattern = fuseNormalize(c.pattern, c.options);
    const normText = fuseNormalize(c.text, c.options);
    return (
      normPattern.length <= 32 &&
      !c.options.includeMatches &&
      c.options.minMatchCharLength === 1 &&
      (normPattern.length === 0 || normPattern !== normText)
    );
  });
  assert.ok(singleChunkScoreSlice.length >= 30);
  assert.deepEqual(
    singleChunkScoreSlice.map((c) => c.id),
    cases.filter((c) => c.id.startsWith('core_')).map((c) => c.id),
  );

  // Verify boundary pattern lengths, whole-field equality, location, minMatchCharLength, and surrogate pairs
  const normLengths = new Set(cases.map((c) => fuseNormalize(c.pattern, c.options).length));
  for (const len of [0, 1, 32, 33, 40, 64, 65]) {
    assert.ok(normLengths.has(len), `Missing normalized pattern length ${len}`);
  }
  assert.ok(cases.some((c) => c.expected.isMatch && c.expected.score === 0 && c.options.includeMatches));
  assert.ok(cases.some((c) => c.expected.isMatch && c.expected.score === 0 && !c.options.includeMatches));
  assert.ok(cases.some((c) => !c.options.ignoreLocation));
  assert.ok(cases.some((c) => c.options.minMatchCharLength === 2 && c.options.includeMatches));
  assert.ok(cases.some((c) => c.options.minMatchCharLength === 2 && !c.options.includeMatches));
  assert.ok(cases.some((c) => [...c.pattern].some((ch) => ch.codePointAt(0) > 0xffff)));
});

test('generates deterministic C++ folding tables matching committed header', () => {
  const first = renderNormalizeTablesHeader();
  const second = renderNormalizeTablesHeader();
  assert.equal(first, second);
  assert.equal(readFileSync(TABLES_HEADER_PATH, 'utf8'), first);
});
