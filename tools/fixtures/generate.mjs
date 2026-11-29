import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fuse from 'fuse.js';

if (Fuse.version !== '7.5.0') {
  throw new Error(`Expected fuse.js 7.5.0, got ${Fuse.version}`);
}

const HERE = dirname(fileURLToPath(import.meta.url));
export const FIXTURES_DIR = resolve(HERE, '../../cpp/tests/fixtures');

const NORMALIZE_RANGES = [
  { start: 0x0000, end: 0x017f, label: 'U+0000..U+017F' },
  { start: 0x0300, end: 0x036f, label: 'U+0300..U+036F' },
];

const NORMALIZE_MODES = [
  { isCaseSensitive: false, ignoreDiacritics: true },
  { isCaseSensitive: false, ignoreDiacritics: false },
  { isCaseSensitive: true, ignoreDiacritics: true },
  { isCaseSensitive: true, ignoreDiacritics: false },
];

const NORMALIZE_STRINGS = [
  ['mini_john_smith', 'John Smith'],
  ['mini_jon_snow', 'Jon Snow'],
  ['mini_johannes_berg', 'Johannes Berg'],
  ['mini_jose_garcia_nfc', 'José García'],
  ['mini_smith_and_co', 'Smith & Co'],
  ['mini_email', 'john@x.com'],
  ['jose_garcia_nfd', 'Jose\u0301 Garci\u0301a'],
  ['strasse_muller', 'Straße Müller'],
  ['lukasz_zolc', 'Łukasz Żółć'],
  ['francois_coeur', 'François Cœur'],
  ['nordic_and_stroked', 'Ærø Đorđe Ħal Ŧor'],
  ['turkish_dotted_dotless_i', 'İstanbul ısparta'],
  ['empty_string', ''],
  ['whitespace_only', '   \t\n  '],
  ['whitespace_separators_words', '  John\t\n\rSmith\u00A0Jr  '],
  ['passthrough_outside_table', 'αβγ €100 東京 🔍'],
];

export const DEFAULT_BITAP_OPTIONS = Object.freeze({
  location: 0,
  threshold: 0.6,
  distance: 100,
  includeMatches: true,
  findAllMatches: false,
  minMatchCharLength: 1,
  isCaseSensitive: false,
  ignoreDiacritics: true,
  ignoreLocation: true,
});

function toUtf16Units(str) {
  const units = new Array(str.length);
  for (let i = 0; i < str.length; i += 1) {
    units[i] = str.charCodeAt(i);
  }
  return units;
}

export function fuseNormalize(text, { isCaseSensitive, ignoreDiacritics }) {
  return new Fuse([], { isCaseSensitive, ignoreDiacritics })._getSearcher(text).pattern;
}

export function fuseFieldNorm(text) {
  return new Fuse([], {}).getIndex().norm.get(text);
}

const opts = (overrides = {}) => ({ ...DEFAULT_BITAP_OPTIONS, ...overrides });
const scoreOnly = (overrides = {}) => opts({ includeMatches: false, ...overrides });

const P32 = 'abcdefghijklmnopqrstuvwxyz012345';
const P33 = 'abcdefghijklmnopqrstuvwxyz0123456';
const P40 = 'abcdefghijklmnopqrstuvwxyz0123456789abcd';
const C64_A = 'aaaaabbbbbcccccdddddeeeeefffff00';
const C64_B = 'ggggghhhhhiiiiijjjjjkkkkklllll11';
const P64 = `${C64_A}${C64_B}`;
const P65 = `${P32}${P32}z`;
const SPARSE_B = 'gxgxgxhxhxhxixixjxjxkxkxlxlx1x1';

const BITAP_CASE_SPECS = [
  // Single-chunk score-only matching (pattern <= 32, includeMatches: false)
  ['core_jhon_vs_jon', 'jhon', 'jon', scoreOnly()],
  ['core_jhon_vs_john', 'jhon', 'john', scoreOnly()],
  ['core_jhon_vs_smith', 'jhon', 'smith', scoreOnly()],
  ['core_mini_jhon_john_smith', 'jhon', 'John Smith', scoreOnly()],
  ['core_mini_jhon_john_email', 'jhon', 'john@x.com', scoreOnly()],
  ['core_mini_jhon_jon_snow', 'jhon', 'Jon Snow', scoreOnly()],
  ['core_mini_jhon_jon_email', 'jhon', 'js@night.org', scoreOnly()],
  ['core_mini_jhon_johannes_berg', 'jhon', 'Johannes Berg', scoreOnly()],
  ['core_mini_jhon_johannes_email', 'jhon', 'hannes@x.com', scoreOnly()],
  ['core_mini_jhon_jose_garcia', 'jhon', 'José García', scoreOnly()],
  ['core_mini_jhon_jose_email', 'jhon', 'jose@x.com', scoreOnly()],
  ['core_mini_jhon_smith_co', 'jhon', 'Smith & Co', scoreOnly()],
  ['core_mini_jhon_office_email', 'jhon', 'office@smith.com', scoreOnly()],
  ['core_mini_smith_john_smith', 'smith', 'John Smith', scoreOnly()],
  ['core_mini_smith_jon_email_boundary', 'smith', 'js@night.org', scoreOnly()],
  ['core_smith_below_threshold', 'smith', 'js@night.org', scoreOnly({ threshold: 0.59 })],
  ['core_john_sm_vs_john_smith', 'john sm', 'John Smith', scoreOnly()],
  ['core_john_sm_vs_mary_jones', 'john sm', 'Mary Jones', scoreOnly()],

  // Past-end and empty-pattern boundaries
  ['core_past_end_john_vs_jo', 'john', 'jo', scoreOnly()],
  ['core_past_end_john_sm_vs_john', 'john sm', 'john', scoreOnly()],
  ['core_past_end_abcdef_vs_ab', 'abcdef', 'ab', scoreOnly()],
  ['core_empty_text', 'john', '', scoreOnly()],
  ['core_empty_pattern', '', 'John Smith', scoreOnly()],
  ['core_empty_after_norm_combining', '\u0301', 'John Smith', scoreOnly()],

  // 1-char queries
  ['core_len1_hit_start', 'j', 'John Smith', scoreOnly()],
  ['core_len1_hit_middle', 's', 'John Smith', scoreOnly()],
  ['core_len1_miss', 'z', 'John Smith', scoreOnly()],

  // Location / distance / ignoreLocation: false
  ['core_loc_default_penalty', 'smith', 'John Smith', scoreOnly({ ignoreLocation: false })],
  ['core_loc_expected_at_5', 'smith', 'John Smith', scoreOnly({ ignoreLocation: false, location: 5 })],
  ['core_loc_small_distance', 'smith', 'John Smith', scoreOnly({ ignoreLocation: false, distance: 10 })],
  ['core_loc_zero_distance_miss', 'smith', 'John Smith', scoreOnly({ ignoreLocation: false, distance: 0, location: 0 })],
  ['core_loc_zero_distance_hit', 'smith', 'John Smith', scoreOnly({ ignoreLocation: false, distance: 0, location: 5 })],
  ['core_loc_past_text_end', 'john', 'John Smith', scoreOnly({ ignoreLocation: false, location: 50 })],
  ['core_loc_fuzzy_near_beats_exact_far', 'john', 'jhon                              john', scoreOnly({ ignoreLocation: false, distance: 50 })],

  // Case, diacritics, and UTF-16 code units >= 256 (ß, ł, Æ, œ)
  ['core_eszett_muller', 'muller', 'Straße Müller', scoreOnly()],
  ['core_eszett_pattern_fold', 'straße', 'Strasse Berlin', scoreOnly()],
  ['core_eszett_keep_diacritics', 'strasse', 'Straße Müller', scoreOnly({ ignoreDiacritics: false })],
  ['core_polish_l_fold', 'lukasz', 'Łukasz Kowalski', scoreOnly()],
  ['core_polish_l_keep_high_unit', 'łódź', 'Miasto Łódź', scoreOnly({ ignoreDiacritics: false })],
  ['core_ae_ligature_exact_sub', 'æ', 'Ærø Island', scoreOnly()],
  ['core_ae_ligature_fuzzy', 'aero', 'Ærø', scoreOnly()],
  ['core_oe_high_code_unit', 'œuf', "Cœur d'œuf", scoreOnly()],
  ['core_surrogate_exact_hit', '🔍', 'Search 🔍 icon', scoreOnly()],
  ['core_surrogate_shared_high_unit', '🔍', 'Lock 🔒 icon', scoreOnly()],
  ['core_case_sensitive_mismatch', 'John', 'john smith', scoreOnly({ isCaseSensitive: true })],

  // 32-char boundary (single word bit 31, no UB on 1u << 31)
  ['core_len32_exact_sub', P32, `__${P32}__`, scoreOnly()],
  ['core_len32_one_error_last_bit', P32, `__${P32.slice(0, 31)}___`, scoreOnly()],
  ['core_len32_threshold_pass_19err', P32, `${P32.slice(0, 13)}${'_'.repeat(19)}!`, scoreOnly()],
  ['core_len32_threshold_fail_20err', P32, `${P32.slice(0, 12)}${'_'.repeat(20)}!`, scoreOnly()],
  ['core_len32_ignore_location_false', P32, `0123456789${P32}`, scoreOnly({ ignoreLocation: false })],
  ['core_len32_after_eszett_expansion', `${'a'.repeat(30)}ß`, `xx${'a'.repeat(30)}ssxx`, scoreOnly()],

  // Match ranges, whole-field equality, and minMatchCharLength
  ['match_mini_jhon_jon_snow', 'jhon', 'Jon Snow', opts()],
  ['match_mini_jhon_john_smith', 'jhon', 'John Smith', opts()],
  ['match_mini_jhon_johannes_split', 'jhon', 'Johannes Berg', opts()],
  ['match_mini_jhon_jose_garcia', 'jhon', 'José García', opts()],
  ['match_mini_jhon_smith_miss', 'jhon', 'Smith & Co', opts()],
  ['match_mini_jose_nfc', 'jose', 'José García', opts()],
  ['match_mini_jose_nfd', 'jose', 'Jose\u0301 Garci\u0301a', opts()],
  ['match_mini_smith_john_smith', 'smith', 'John Smith', opts()],
  ['match_mini_smith_office_email', 'smith', 'office@smith.com', opts()],
  ['match_multiple_exact_indexof', 'ab', 'ab xx ab', opts()],

  // Whole-field equality shortcut (score 0 vs 0.001)
  ['exact_field_john_smith', 'john smith', 'John Smith', opts()],
  ['exact_field_score_only_zero', 'john smith', 'John Smith', scoreOnly()],
  ['exact_field_jose_diacritics', 'jose', 'José', opts()],
  ['exact_field_lukasz', 'lukasz', 'Łukasz', opts()],
  ['exact_field_eszett_normalized_len', 'strasse', 'Straße', opts()],
  ['exact_field_len1_valid', 'a', 'a', opts({ minMatchCharLength: 1 })],
  ['exact_field_shorter_than_min_len', 'a', 'a', opts({ minMatchCharLength: 2 })],
  ['exact_empty_both_after_norm_miss', '\u0301', '\u0300', opts()],

  // minMatchCharLength filtering and match invalidation
  ['minlen1_isolated_single_chars', 'ab', 'axb', opts({ minMatchCharLength: 1 })],
  ['minlen2_drops_single_chars_to_miss', 'ab', 'axb', opts({ minMatchCharLength: 2 })],
  ['minlen2_score_only_drops_to_miss', 'ab', 'axb', scoreOnly({ minMatchCharLength: 2 })],
  ['minlen2_score_only_keeps_hit', 'jhon', 'Johannes Berg', scoreOnly({ minMatchCharLength: 2 })],
  ['minlen2_johannes_keeps_both', 'jhon', 'Johannes Berg', opts({ minMatchCharLength: 2 })],
  ['minlen3_johannes_drops_short_span', 'jhon', 'Johannes Berg', opts({ minMatchCharLength: 3 })],
  ['minlen4_johannes_becomes_miss', 'jhon', 'Johannes Berg', opts({ minMatchCharLength: 4 })],

  // Special characters & boundaries with includeMatches: true
  ['match_eszett_muller_shifted_norm_indices', 'muller', 'Straße Müller', opts()],
  ['match_nfd_garcia_shrunk_norm_indices', 'garcia', 'Jose\u0301 Garci\u0301a', opts()],
  ['match_polish_l', 'lukasz', 'Łukasz Kowalski', opts()],
  ['match_ae_ligature', 'æ', 'Ærø', opts()],
  ['match_oe_high_unit', 'œuf', "Cœur d'œuf", opts()],
  ['match_euro_symbol_high_unit', '€10', 'Price: €100', opts()],
  ['match_surrogate_exact_indices', '🔍', 'Search 🔍 icon', opts()],
  ['match_surrogate_shared_high_unit', '🔍', 'Lock 🔒 icon', opts()],
  ['match_len1_single', 'é', 'José García', opts()],
  ['match_len32_exact_sub', P32, `xx${P32}yy`, opts({ ignoreLocation: false })],

  // Multi-chunk patterns (> 32 UTF-16 code units: 33, 40, 64, 65)
  ['chunk33_exact_score_only', P33, `__${P33}__`, scoreOnly()],
  ['chunk33_exact_with_matches', P33, `__${P33}__`, opts()],
  ['chunk33_ignore_location_false', P33, `01234${P33}`, opts({ ignoreLocation: false })],
  ['chunk33_miss', P33, 'completely unrelated short text', opts()],
  ['chunk33_via_eszett_expansion', `${'a'.repeat(31)}ß`, `xx${'a'.repeat(31)}ssxx`, opts()],
  ['chunk33_surrogate_split_across_32', `${'a'.repeat(31)}🔍`, `xx${'a'.repeat(31)}🔍yy`, opts()],
  ['chunk40_exact_field_zero_score', P40, P40, opts()],
  ['chunk40_exact_sub_score_only', P40, `__${P40}__`, scoreOnly()],
  ['chunk40_exact_sub_matches', P40, `__${P40}__`, opts()],
  ['chunk40_first_chunk_only_ignore_loc', P40, `${P40.slice(0, 32)}________`, opts({ threshold: 0.2 })],
  ['chunk40_first_chunk_only_loc_sensitive', P40, `${P40.slice(0, 32)}________`, opts({ threshold: 0.2, ignoreLocation: false })],
  ['chunk40_second_chunk_only_ignore_loc', P40, `________${P40.slice(8)}`, opts({ threshold: 0.2 })],
  ['chunk40_disjoint_chunks_merged_indices', P40, `${P40.slice(0, 32)}____${P40.slice(8)}`, opts({ threshold: 0.2 })],
  ['chunk40_nonmatching_chunk_sub1_score_loc_false', P40, `${P40.slice(0, 32)}${P40.slice(9)}`, opts({ threshold: 0.145, distance: 200, ignoreLocation: false })],
  ['chunk40_miss', P40, 'no chunks match here at all', opts({ threshold: 0.2 })],
  ['chunk64_exact_score_only', P64, `__${P64}__`, scoreOnly()],
  ['chunk64_adjacent_chunks_merged', P64, `__${P64}__`, opts()],
  ['chunk64_reversed_chunks_sorted', P64, `xx${C64_B}__${C64_A}yy`, opts({ threshold: 0.2 })],
  ['chunk64_reversed_adjacent_sorted_and_merged', P64, `xx${C64_B}${C64_A}yy`, opts({ threshold: 0.2 })],
  ['chunk65_three_chunks_matches', P65, `prefix_${P65}_suffix`, opts()],
  ['chunk65_three_chunks_loc_false', P65, `prefix_${P65}_suffix`, opts({ ignoreLocation: false })],

  // Multi-chunk minMatchCharLength: a dropped chunk still adds its score to the average
  ['chunk64_minlen2_drops_sparse_chunk', P64, `${C64_A}__${SPARSE_B}`, opts({ minMatchCharLength: 2 })],
  ['chunk64_minlen2_drops_sparse_chunk_score_only', P64, `${C64_A}__${SPARSE_B}`, scoreOnly({ minMatchCharLength: 2 })],
  ['chunk64_minlen2_drops_sparse_chunk_loc_false', P64, `${C64_A}__${SPARSE_B}`, opts({ minMatchCharLength: 2, ignoreLocation: false, distance: 1000 })],
  ['chunk40_minlen33_drops_every_chunk', P40, `${P40.slice(0, 32)}________`, opts({ minMatchCharLength: 33 })],
];

export function buildNormalizeFixture() {
  const combinations = NORMALIZE_MODES.map((options) => {
    const codePoints = [];
    for (const { start, end } of NORMALIZE_RANGES) {
      for (let cp = start; cp <= end; cp += 1) {
        const input = String.fromCodePoint(cp);
        const output = fuseNormalize(input, options);
        const hex = `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;
        codePoints.push({ cp, hex, input, output, utf16: toUtf16Units(output) });
      }
    }
    return { options, codePoints };
  });

  const strings = NORMALIZE_STRINGS.map(([id, input]) => ({
    id,
    input,
    inputUtf16: toUtf16Units(input),
    fieldNorm: fuseFieldNorm(input),
    results: NORMALIZE_MODES.map((options) => {
      const output = fuseNormalize(input, options);
      return { ...options, output, utf16: toUtf16Units(output) };
    }),
  }));

  return { generator: 'tools/fixtures/generate.mjs', fuseVersion: Fuse.version, ranges: NORMALIZE_RANGES, combinations, strings };
}

export function buildBitapFixture() {
  const seenIds = new Set();
  const cases = BITAP_CASE_SPECS.map(([id, pattern, text, options]) => {
    if (seenIds.has(id)) throw new Error(`Duplicate bitap fixture id: ${id}`);
    seenIds.add(id);
    const match = Fuse.match(pattern, text, options);
    const expected = match.indices !== undefined
      ? { isMatch: match.isMatch, score: match.score, indices: match.indices }
      : { isMatch: match.isMatch, score: match.score };
    return { id, pattern, text, options, expected };
  });
  return { generator: 'tools/fixtures/generate.mjs', fuseVersion: Fuse.version, defaultOptions: DEFAULT_BITAP_OPTIONS, cases };
}

function serializeNormalize(f) {
  const combos = f.combinations.map((c) => (
    `    {\n      "options": ${JSON.stringify(c.options)},\n      "codePoints": [\n${c.codePoints.map((e) => `        ${JSON.stringify(e)}`).join(',\n')}\n      ]\n    }`
  )).join(',\n');
  const strings = f.strings.map((s) => (
    `    {\n      "id": ${JSON.stringify(s.id)},\n      "input": ${JSON.stringify(s.input)},\n      "inputUtf16": ${JSON.stringify(s.inputUtf16)},\n      "fieldNorm": ${JSON.stringify(s.fieldNorm)},\n      "results": [\n${s.results.map((r) => `        ${JSON.stringify(r)}`).join(',\n')}\n      ]\n    }`
  )).join(',\n');
  return `{\n  "generator": ${JSON.stringify(f.generator)},\n  "fuseVersion": ${JSON.stringify(f.fuseVersion)},\n  "ranges": ${JSON.stringify(f.ranges)},\n  "combinations": [\n${combos}\n  ],\n  "strings": [\n${strings}\n  ]\n}\n`;
}

function serializeBitap(f) {
  const rows = f.cases.map((c) => `    ${JSON.stringify(c)}`).join(',\n');
  return `{\n  "generator": ${JSON.stringify(f.generator)},\n  "fuseVersion": ${JSON.stringify(f.fuseVersion)},\n  "defaultOptions": ${JSON.stringify(f.defaultOptions)},\n  "cases": [\n${rows}\n  ]\n}\n`;
}

export function renderAllFixtures() {
  return {
    'normalize.json': serializeNormalize(buildNormalizeFixture()),
    'bitap.json': serializeBitap(buildBitapFixture()),
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const rendered = renderAllFixtures();
  if (process.argv.includes('--check')) {
    for (const [name, expected] of Object.entries(rendered)) {
      const target = resolve(FIXTURES_DIR, name);
      if (readFileSync(target, 'utf8') !== expected) {
        throw new Error(`Fixture out of date: ${target}. Run 'npm --prefix tools/fixtures run generate'.`);
      }
    }
  } else {
    mkdirSync(FIXTURES_DIR, { recursive: true });
    for (const [name, content] of Object.entries(rendered)) {
      writeFileSync(resolve(FIXTURES_DIR, name), content, 'utf8');
    }
  }
}
