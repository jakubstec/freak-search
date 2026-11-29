import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import Fuse from 'fuse.js';
import {
  CONTACT_KEYS,
  DEFAULT_SEARCH_OPTIONS,
  FIXTURES_DIR,
  STANDARD_SEARCH_QUERIES,
  buildBitapFixture,
  buildNormalizeFixture,
  buildSearchFixture,
  fuseNormalize,
  generateContacts,
  materializeCorpus,
  renderAllFixtures,
} from './generate.mjs';
import { TABLES_HEADER_PATH, renderNormalizeTablesHeader } from './generate-tables.mjs';

test('pins exact fuse.js 7.5.0 without range prefix', () => {
  const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.dependencies['fuse.js'], '7.5.0');
  assert.equal(Fuse.version, '7.5.0');
});

const SEARCH_FIXTURE = buildSearchFixture();

test('produces byte-identical valid JSON across runs and matches committed files', () => {
  const first = renderAllFixtures();
  const second = renderAllFixtures();

  assert.equal(first['normalize.json'], second['normalize.json']);
  assert.equal(first['bitap.json'], second['bitap.json']);
  assert.equal(first['search.json'], second['search.json']);

  assert.deepEqual(JSON.parse(first['normalize.json']), buildNormalizeFixture());
  assert.deepEqual(JSON.parse(first['bitap.json']), buildBitapFixture());
  assert.deepEqual(JSON.parse(first['search.json']), SEARCH_FIXTURE);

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

test('reconstructs generated 2k and 40k contact corpora identically from embedded spec', () => {
  const { corpora } = SEARCH_FIXTURE;
  for (const [id, expectedCount] of [['contacts_2k', 2000], ['contacts_40k', 40000]]) {
    const corpus = corpora[id];
    const fromSpec = materializeCorpus(corpus);
    const direct = generateContacts(expectedCount, 42);
    assert.equal(fromSpec.length, expectedCount);
    assert.deepEqual(fromSpec, direct);
    for (const { index, document } of corpus.sample) {
      assert.deepEqual(fromSpec[index], document);
    }
  }
});

test('covers mini rankings, position tie-breaking, 40k slice, limits, maxScore, empty queries, and bounds', () => {
  const { corpora, cases } = SEARCH_FIXTURE;
  const byId = new Map(cases.map((c) => [c.id, c]));

  // Mini corpus reference rankings and scores
  assert.deepEqual(byId.get('mini_jhon').expected.map((h) => h.id), ['2', '1', '3', '4']);
  assert.ok(Math.abs(byId.get('mini_jhon').expected[0].score - 0.412939) < 1e-6);
  assert.deepEqual(byId.get('mini_jose').expected.map((h) => h.id), ['4', '1', '2', '3']);
  assert.ok(Math.abs(byId.get('mini_jose').expected[0].score - 0.003855) < 1e-6);
  assert.deepEqual(byId.get('mini_smith').expected.map((h) => h.id), ['5', '1', '2']);
  assert.ok(Math.abs(byId.get('mini_smith').expected[0].score - 0.007015) < 1e-6);

  // Equal scores break ties strictly by ascending input position, never string or numeric id
  for (const id of ['ties_jhon_no_limit', 'ties_jhon_limit_2', 'ties_jhon_limit_5', 'ties_exact_field_zero_score']) {
    const hits = byId.get(id).expected;
    for (let i = 1; i < hits.length; i += 1) {
      assert.ok(hits[i].score >= hits[i - 1].score);
      if (hits[i].score === hits[i - 1].score) {
        assert.ok(hits[i].position > hits[i - 1].position, `${id} broke tie out of position order`);
      }
    }
  }
  assert.deepEqual(byId.get('ties_jhon_no_limit').expected.map((h) => h.id), ['9', '1', '11', '10', '2', '20', '100']);
  assert.deepEqual(byId.get('ties_jhon_limit_2').expected.map((h) => h.id), ['9', '1']);

  // Non-empty, non-maxScore slice on contacts_40k contains the exact 11 standard queries
  const slice40k = cases.filter(
    (c) => c.corpus === 'contacts_40k' && c.searchOptions.maxScore === undefined && c.query.trim().length > 0,
  );
  assert.equal(slice40k.length, 11);
  assert.deepEqual(slice40k.map((c) => c.query), STANDARD_SEARCH_QUERIES.map(([, q]) => q));

  // Limits, maxScore, empty/whitespace vs combining-mark query, and adjacent-field boundary safety
  assert.deepEqual(byId.get('mini_jhon_limit_0').expected, []);
  assert.deepEqual(byId.get('mini_empty_limit_0').expected, []);
  assert.deepEqual(byId.get('mini_smith_max_score_0_1').expected.map((h) => h.id), ['5', '1']);
  assert.deepEqual(byId.get('mini_exact_max_score_0').expected, []);
  assert.equal(byId.get('single_key_max_score_exact_0_5').expected[2].score, 0.5);
  assert.deepEqual(byId.get('single_key_max_score_exact_0_5').expected.map((h) => h.id), ['sk-1', 'sk-2', 'sk-3']);
  assert.equal(byId.get('single_key_max_score_exact_0_25').expected[1].score, 0.25);
  assert.deepEqual(byId.get('single_key_max_score_exact_0_25').expected.map((h) => h.id), ['sk-1', 'sk-2']);
  assert.deepEqual(byId.get('mini_empty_no_limit').expected, [0, 1, 2, 3, 4].map((p) => ({ position: p, id: String(p + 1) })));
  assert.deepEqual(byId.get('mini_empty_with_max_score').expected, [0, 1].map((p) => ({ position: p, id: String(p + 1) })));
  assert.deepEqual(byId.get('mini_whitespace_limit_3').expected, [0, 1, 2].map((p) => ({ position: p, id: String(p + 1) })));
  assert.deepEqual(byId.get('mini_whitespace_with_max_score').expected, [0, 1].map((p) => ({ position: p, id: String(p + 1) })));
  assert.deepEqual(byId.get('mini_unicode_whitespace_limit_2').expected, [0, 1].map((p) => ({ position: p, id: String(p + 1) })));
  assert.deepEqual(byId.get('mini_combining_acute_query').expected, []);
  assert.deepEqual(byId.get('strasse_muller_combining_query').expected, []);
  assert.deepEqual(byId.get('strasse_muller_combining_keep_diacritics').expected.slice(0, 2).map((h) => h.id), ['sm-9', 'sm-10']);
  assert.deepEqual(byId.get('strasse_muller_query_strasse').expected.map((h) => h.id), ['sm-1', 'sm-14']);
  assert.deepEqual(byId.get('strasse_muller_original_norm_and_missing_key').expected.slice(0, 2).map((h) => h.id), ['sm-16', 'sm-15']);
  assert.deepEqual(byId.get('three_keys_exact_zero_score_weights').expected.map((h) => h.id), ['tk-6', 'tk-5', 'tk-1', 'tk-2']);
  assert.equal(byId.get('three_keys_exact_zero_score_weights').expected[0].score, 2 ** -39);
  assert.equal(byId.get('three_keys_exact_zero_score_weights').expected[1].score, 2 ** -26);
  assert.equal(byId.get('three_keys_exact_zero_score_weights').expected[2].score, 2 ** -13);
  assert.equal(byId.get('three_keys_exact_zero_score_weights').expected[3].score, 2 ** -13);
  assert.deepEqual(byId.get('empty_corpus_nonempty_query').expected, []);
  assert.deepEqual(byId.get('empty_corpus_empty_query').expected, []);
  assert.deepEqual(byId.get('strasse_muller_boundary_bleed_strict').expected, []);
  assert.ok(byId.get('mini_include_matches_false').expected.every((h) => h.matches === undefined));
  assert.equal(corpora.single_key.keys.length, 1);
  assert.equal(corpora.three_keys.keys.length, 3);
});

test('documents intentional divergence between library defaults and bare fuse.js defaults', () => {
  const docs = [
    { id: '1', name: 'José', email: 'u1@x.ir' },
    { id: '2', name: 'Żółć', email: 'u2@x.ir' },
    { id: '3', name: `${'x'.repeat(120)} Smith`, email: 'u3@x.ir' },
  ];
  const bareFuse = new Fuse(docs, { keys: CONTACT_KEYS, includeScore: true });
  const freakDefaultFuse = new Fuse(docs, { ...DEFAULT_SEARCH_OPTIONS, keys: CONTACT_KEYS, includeScore: true });

  // Bare fuse.js defaults ignoreDiacritics to false: 'José' incurs an edit penalty on 'jose', and 'Żółć' misses 'zolc'
  assert.ok(bareFuse.search('jose')[0].score > 0.1);
  assert.ok(freakDefaultFuse.search('jose')[0].score < 1e-6);
  assert.deepEqual(bareFuse.search('zolc').map((r) => r.item.id), []);
  assert.deepEqual(freakDefaultFuse.search('zolc').map((r) => r.item.id), ['2']);

  // Bare fuse.js defaults ignoreLocation to false, rejecting exact matches far past location + distance
  assert.deepEqual(bareFuse.search('smith').map((r) => r.item.id), []);
  assert.deepEqual(freakDefaultFuse.search('smith').map((r) => r.item.id), ['3']);
});
