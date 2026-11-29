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

export const DEFAULT_SEARCH_OPTIONS = DEFAULT_BITAP_OPTIONS;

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

const VALID_SEARCH_OPT_KEYS = new Set(['limit', 'maxScore']);
const opts = (overrides = {}) => {
  for (const key of Object.keys(overrides)) {
    if (!Object.hasOwn(DEFAULT_BITAP_OPTIONS, key)) throw new Error(`Unknown option override: ${key}`);
  }
  return { ...DEFAULT_BITAP_OPTIONS, ...overrides };
};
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

const CONTACT_FIRST = [
  'John', 'Jane', 'Michael', 'Sarah', 'David', 'Emily', 'Robert', 'Lisa',
  'William', 'Mary', 'James', 'Patricia', 'Richard', 'Jennifer', 'Thomas', 'Linda',
  'Charles', 'Barbara', 'Joseph', 'Elizabeth', 'José', 'François', 'Müller', 'Łukasz',
];

const CONTACT_LAST = [
  'Smith', 'Johnson', 'Williams', 'Brown', 'Jones', 'Garcia', 'Miller', 'Davis',
  'Rodriguez', 'Martinez', 'Hernandez', 'Lopez', 'Gonzalez', 'Wilson', 'Anderson', 'Thomas',
  'Taylor', 'Moore', 'Jackson', 'Martin', 'Lee', 'Perez', 'Thompson', 'White',
];

export const CONTACT_KEYS = Object.freeze([{ name: 'name', weight: 1 }, { name: 'email', weight: 0.5 }].map(Object.freeze));

export const STANDARD_SEARCH_QUERIES = Object.freeze([
  ['exact_john_smith', 'John Smith'], ['typo_jhon', 'jhon'], ['prefix_joh', 'joh'],
  ['two_word_john_sm', 'john sm'], ['miss_zzzznotfound', 'zzzznotfound'], ['ascii_jose', 'jose'],
  ['accent_jose', 'josé'], ['ascii_francois', 'francois'], ['ascii_muller', 'muller'],
  ['ascii_lukasz', 'lukasz'], ['stroked_lukasz', 'łukasz'],
]);

export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    let t = (state = (state + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const toSlugPart = (part) => part.toLowerCase().replace(/[^a-z0-9]/g, '');

export function generateContacts(count, seed = 42) {
  const rand = mulberry32(seed);
  const contacts = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const first = CONTACT_FIRST[Math.floor(rand() * CONTACT_FIRST.length)];
    const last = CONTACT_LAST[Math.floor(rand() * CONTACT_LAST.length)];
    const slug = `${first}.${last}`.toLowerCase().replace(/[^a-z0-9.]/g, '');
    contacts[i] = { id: String(i + 1), name: `${first} ${last}`, email: `${slug}${i}@example.com` };
  }
  return contacts;
}

function buildGeneratedCorpus(id, count, seed = 42) {
  const docs = generateContacts(count, seed);
  return {
    id,
    kind: 'generated',
    keys: CONTACT_KEYS,
    generator: {
      algorithm: 'mulberry32',
      seed,
      count,
      idTemplate: '{indexPlusOne}',
      nameTemplate: '{first.name} {last.name}',
      emailTemplate: '{first.slug}.{last.slug}{index}@example.com',
      first: CONTACT_FIRST.map((name) => ({ name, slug: toSlugPart(name) })),
      last: CONTACT_LAST.map((name) => ({ name, slug: toSlugPart(name) })),
    },
    sample: (count <= 6
      ? Array.from({ length: count }, (_, index) => index)
      : [0, 1, 2, count - 3, count - 2, count - 1]
    ).map((index) => ({ index, document: docs[index] })),
  };
}

export function materializeCorpus(corpus) {
  if (corpus.kind === 'inline') return corpus.documents;
  const { seed, count, first, last } = corpus.generator;
  const rand = mulberry32(seed);
  const docs = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const f = first[Math.floor(rand() * first.length)];
    const l = last[Math.floor(rand() * last.length)];
    docs[i] = { id: String(i + 1), name: `${f.name} ${l.name}`, email: `${f.slug}.${l.slug}${i}@example.com` };
  }
  return docs;
}

const MINI_DOCS = [
  { id: '1', name: 'John Smith', email: 'john@x.com' },
  { id: '2', name: 'Jon Snow', email: 'js@night.org' },
  { id: '3', name: 'Johannes Berg', email: 'hannes@x.com' },
  { id: '4', name: 'José García', email: 'jose@x.com' },
  { id: '5', name: 'Smith & Co', email: 'office@smith.com' },
];

const TIES_DOCS = [
  { id: '10', name: 'John Doe', email: 'u1@x.ir' },
  { id: '9', name: 'Jon Poe', email: 'u2@x.ir' },
  { id: '2', name: 'John Doe', email: 'u3@x.ir' },
  { id: '3', name: 'Zac Wu', email: 'u4@x.ir' },
  { id: '20', name: 'John Doe', email: 'u5@x.ir' },
  { id: '1', name: 'Jon Poe', email: 'u6@x.ir' },
  { id: '11', name: 'Jon Poe', email: 'u7@x.ir' },
  { id: '100', name: 'John Doe', email: 'u8@x.ir' },
];

const STRASSE_MULLER_DOCS = [
  { id: 'sm-1', name: 'Straße Müller', email: 'muller@berlin.de' },
  { id: 'sm-2', name: 'Jose\u0301 Garci\u0301a', email: 'garcia@madrid.es' },
  { id: 'sm-3', name: 'Łukasz Żółć', email: 'lukasz@krakow.pl' },
  { id: 'sm-4', name: 'François Cœur', email: 'coeur@lyon.fr' },
  { id: 'sm-5', name: 'Search 🔍 icon', email: 'find@icons.dev' },
  { id: 'sm-6', name: 'Lock 🔒 icon', email: 'lock@icons.dev' },
  { id: 'sm-7', name: 'Empty Email', email: '' },
  { id: 'sm-8', name: '   ', email: 'blank-name@icons.dev' },
  { id: 'sm-9', name: '\u0301', email: 'combining-name@icons.dev' },
  { id: 'sm-10', name: '   ', email: '\u0301' },
  { id: 'sm-11', name: 'jo', email: 'hn@x.com' },
  { id: 'sm-12', name: 'hn@y.com', email: 'zz@y.com' },
  { id: 'sm-13', name: `prefix_${P40}_suffix`, email: 'long@chunk.dev' },
  { id: 'sm-14', name: 'Jose\u0301 Straße', email: 'net-equal@berlin.de' },
  { id: 'sm-15', name: 'Alan \u0301 Kulp' },
  { id: 'sm-16', name: 'Alan  Kulp' },
];

const THREE_KEYS_DOCS = [
  { id: 'tk-1', title: 'Senior Engineer', company: 'Acme', notes: 'platform team' },
  { id: 'tk-2', title: 'Platform Lead', company: 'Acme', notes: 'senior mentor' },
  { id: 'tk-3', title: 'Product Designer', company: 'Senior Studio', notes: 'mobile ui' },
  { id: 'tk-4', title: 'Senior Architect', company: 'Senior Labs', notes: 'senior advisor' },
  { id: 'tk-5', title: 'Acme', company: 'Orbit', notes: 'ops' },
  { id: 'tk-6', title: 'Acme', company: 'Acme', notes: 'ops' },
];

const SINGLE_KEY_DOCS = [
  { id: 'sk-1', name: 'john' },
  { id: 'sk-2', name: 'jon' },
  { id: 'sk-3', name: 'jo' },
];

const SEARCH_CASE_SPECS = [
  // Mini corpus: baseline rankings, limits, maxScore, empty/blank/combining queries, and option overrides
  ['mini_jhon', 'mini', 'jhon'],
  ['mini_jose', 'mini', 'jose'],
  ['mini_smith', 'mini', 'smith'],
  ['mini_exact_field', 'mini', 'John Smith'],
  ['mini_miss', 'mini', 'zzzznotfound'],
  ['mini_jhon_limit_0', 'mini', 'jhon', {}, { limit: 0 }],
  ['mini_jhon_limit_1', 'mini', 'jhon', {}, { limit: 1 }],
  ['mini_jhon_limit_2', 'mini', 'jhon', {}, { limit: 2 }],
  ['mini_jhon_limit_5', 'mini', 'jhon', {}, { limit: 5 }],
  ['mini_smith_max_score_0_1', 'mini', 'smith', {}, { maxScore: 0.1 }],
  ['mini_smith_max_score_and_limit', 'mini', 'smith', {}, { limit: 1, maxScore: 0.1 }],
  ['mini_exact_max_score_0', 'mini', 'John Smith', {}, { maxScore: 0 }],
  ['mini_exact_max_score_1e_6', 'mini', 'John Smith', {}, { maxScore: 1e-6 }],
  ['mini_empty_no_limit', 'mini', ''],
  ['mini_empty_limit_2', 'mini', '', {}, { limit: 2 }],
  ['mini_empty_limit_0', 'mini', '', {}, { limit: 0 }],
  ['mini_empty_with_max_score', 'mini', '', {}, { limit: 2, maxScore: 0.1 }],
  ['mini_whitespace_no_limit', 'mini', '   \t\n'],
  ['mini_whitespace_limit_3', 'mini', '   \t\n', {}, { limit: 3 }],
  ['mini_whitespace_with_max_score', 'mini', '   \t\n', {}, { limit: 2, maxScore: 0 }],
  ['mini_unicode_whitespace_limit_2', 'mini', '\u00A0\u2003\u3000\uFEFF', {}, { limit: 2 }],
  ['mini_combining_acute_query', 'mini', '\u0301'],
  ['mini_include_matches_false', 'mini', 'jhon', { includeMatches: false }],
  ['mini_ignore_location_false', 'mini', 'smith', { ignoreLocation: false }],
  ['mini_ignore_diacritics_false', 'mini', 'jose', { ignoreDiacritics: false }],
  ['mini_case_sensitive_true', 'mini', 'John', { isCaseSensitive: true }],
  ['mini_min_match_char_length_2', 'mini', 'jhon', { minMatchCharLength: 2 }],
  ['mini_strict_threshold', 'mini', 'jhon', { threshold: 0.3 }],

  // Ties corpus: equal-score records with non-monotonic string/numeric IDs, with and without limit
  ['ties_jhon_no_limit', 'ties', 'jhon'],
  ['ties_jhon_limit_2', 'ties', 'jhon', {}, { limit: 2 }],
  ['ties_jhon_limit_5', 'ties', 'jhon', {}, { limit: 5 }],
  ['ties_exact_field_zero_score', 'ties', 'john doe'],
  ['ties_exact_field_limit_2', 'ties', 'john doe', {}, { limit: 2 }],

  // Normalization length changes, surrogates, blank/combining fields, multi-chunk, and adjacent-field bounds
  ['strasse_muller_query_muller', 'strasse_muller', 'muller'],
  ['strasse_muller_query_strasse', 'strasse_muller', 'straße'],
  ['strasse_muller_query_garcia_nfd', 'strasse_muller', 'garcia'],
  ['strasse_muller_query_lukasz', 'strasse_muller', 'lukasz'],
  ['strasse_muller_query_coeur', 'strasse_muller', 'cœur'],
  ['strasse_muller_surrogate_magnifier', 'strasse_muller', '🔍', { threshold: 0.4 }],
  ['strasse_muller_boundary_bleed_default', 'strasse_muller', 'john'],
  ['strasse_muller_boundary_bleed_strict', 'strasse_muller', 'john', { threshold: 0.4 }],
  ['strasse_muller_long_pattern_chunk40', 'strasse_muller', P40, { threshold: 0.2 }],
  ['strasse_muller_original_norm_and_missing_key', 'strasse_muller', 'kulp'],
  ['strasse_muller_combining_query', 'strasse_muller', '\u0301'],
  ['strasse_muller_combining_keep_diacritics', 'strasse_muller', '\u0301', { ignoreDiacritics: false }],
  ['strasse_muller_empty_query', 'strasse_muller', ''],

  // Empty corpus, single-key corpus (exact binary 0.25 / 0.5 scores for score === maxScore), and three weighted keys
  ['empty_corpus_nonempty_query', 'empty_corpus', 'jhon'],
  ['empty_corpus_empty_query', 'empty_corpus', ''],
  ['single_key_max_score_exact_0_5', 'single_key', 'john', {}, { maxScore: 0.5 }],
  ['single_key_max_score_exact_0_25', 'single_key', 'john', {}, { maxScore: 0.25 }],
  ['three_keys_senior', 'three_keys', 'senior'],
  ['three_keys_platform_lead', 'three_keys', 'platform', { includeMatches: false }],
  ['three_keys_exact_zero_score_weights', 'three_keys', 'acme', { threshold: 0.3 }],

  // Deterministic 2k corpus: 11 standard queries plus maxScore, limit, score-only, and whitespace query
  ...STANDARD_SEARCH_QUERIES.map(([slug, query]) => [`contacts_2k_${slug}`, 'contacts_2k', query, {}, { limit: 20 }]),
  ['contacts_2k_jhon_limit_5', 'contacts_2k', 'jhon', {}, { limit: 5 }],
  ['contacts_2k_jhon_score_only', 'contacts_2k', 'jhon', { includeMatches: false }, { limit: 20 }],
  ['contacts_2k_john_smith_max_score', 'contacts_2k', 'John Smith', {}, { limit: 20, maxScore: 0.35 }],
  ['contacts_2k_whitespace_limit_5', 'contacts_2k', '   \t\n', {}, { limit: 5 }],

  // Deterministic 40k corpus: 11 standard queries (exact non-empty non-maxScore slice) plus maxScore and empty query
  ...STANDARD_SEARCH_QUERIES.map(([slug, query]) => [`contacts_40k_${slug}`, 'contacts_40k', query, {}, { limit: 20 }]),
  ['contacts_40k_email_max_score', 'contacts_40k', 'thomas.hernandez0', {}, { limit: 20, maxScore: 0.1 }],
  ['contacts_40k_empty_limit_5', 'contacts_40k', '', {}, { limit: 5 }],
];

export function buildSearchFixture() {
  const corpora = {
    empty_corpus: { id: 'empty_corpus', kind: 'inline', keys: CONTACT_KEYS, documents: [] },
    single_key: { id: 'single_key', kind: 'inline', keys: [{ name: 'name', weight: 1 }], documents: SINGLE_KEY_DOCS },
    mini: { id: 'mini', kind: 'inline', keys: CONTACT_KEYS, documents: MINI_DOCS },
    ties: { id: 'ties', kind: 'inline', keys: CONTACT_KEYS, documents: TIES_DOCS },
    strasse_muller: { id: 'strasse_muller', kind: 'inline', keys: CONTACT_KEYS, documents: STRASSE_MULLER_DOCS },
    three_keys: {
      id: 'three_keys',
      kind: 'inline',
      keys: [
        { name: 'title', weight: 2 },
        { name: 'company', weight: 1 },
        { name: 'notes', weight: 1 },
      ],
      documents: THREE_KEYS_DOCS,
    },
    contacts_2k: buildGeneratedCorpus('contacts_2k', 2000, 42),
    contacts_40k: buildGeneratedCorpus('contacts_40k', 40000, 42),
  };

  const docsCache = new Map();
  const fuseCache = new Map();
  const getFuse = (corpusId, indexOptions) => {
    const cacheKey = `${corpusId}:${JSON.stringify(indexOptions)}`;
    let fuse = fuseCache.get(cacheKey);
    if (!fuse) {
      let docs = docsCache.get(corpusId);
      if (!docs) {
        docs = materializeCorpus(corpora[corpusId]);
        docsCache.set(corpusId, docs);
      }
      fuse = new Fuse(docs, { ...indexOptions, keys: corpora[corpusId].keys, includeScore: true, shouldSort: true });
      fuseCache.set(cacheKey, fuse);
    }
    return fuse;
  };

  const seenIds = new Set();
  const cases = SEARCH_CASE_SPECS.map(([id, corpus, query, optOverrides = {}, searchOptions = {}]) => {
    if (seenIds.has(id)) throw new Error(`Duplicate search fixture id: ${id}`);
    if (!Object.hasOwn(corpora, corpus)) throw new Error(`Unknown search corpus: ${corpus}`);
    for (const key of Object.keys(searchOptions)) {
      if (!VALID_SEARCH_OPT_KEYS.has(key)) throw new Error(`Unknown search option: ${key}`);
    }
    seenIds.add(id);
    const options = opts(optOverrides);
    const fuse = getFuse(corpus, options);
    const fuseSearchOpts = searchOptions.limit !== undefined ? { limit: searchOptions.limit } : undefined;
    let raw = fuse.search(query, fuseSearchOpts);
    if (searchOptions.maxScore !== undefined && query.trim().length > 0) {
      raw = raw.filter((r) => r.score <= searchOptions.maxScore);
    }
    const expected = raw.map((r) => {
      const hit = { position: r.refIndex, id: r.item.id };
      if (r.score !== undefined) hit.score = r.score;
      if (r.matches !== undefined) hit.matches = r.matches.map((m) => ({ key: m.key, indices: m.indices }));
      return hit;
    });
    return { id, corpus, query, options, searchOptions, expected };
  });

  return { generator: 'tools/fixtures/generate.mjs', fuseVersion: Fuse.version, defaultOptions: DEFAULT_SEARCH_OPTIONS, corpora, cases };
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

function serializeSearch(f) {
  const corporaEntries = Object.entries(f.corpora).map(([id, c]) => `    ${JSON.stringify(id)}: ${JSON.stringify(c)}`).join(',\n');
  const rows = f.cases.map((c) => {
    const hits = c.expected.length === 0
      ? '[]'
      : `[\n${c.expected.map((h) => `        ${JSON.stringify(h)}`).join(',\n')}\n      ]`;
    return `    {\n      "id": ${JSON.stringify(c.id)},\n      "corpus": ${JSON.stringify(c.corpus)},\n      "query": ${JSON.stringify(c.query)},\n      "options": ${JSON.stringify(c.options)},\n      "searchOptions": ${JSON.stringify(c.searchOptions)},\n      "expected": ${hits}\n    }`;
  }).join(',\n');
  return `{\n  "generator": ${JSON.stringify(f.generator)},\n  "fuseVersion": ${JSON.stringify(f.fuseVersion)},\n  "defaultOptions": ${JSON.stringify(f.defaultOptions)},\n  "corpora": {\n${corporaEntries}\n  },\n  "cases": [\n${rows}\n  ]\n}\n`;
}

export function renderAllFixtures() {
  return {
    'normalize.json': serializeNormalize(buildNormalizeFixture()),
    'bitap.json': serializeBitap(buildBitapFixture()),
    'search.json': serializeSearch(buildSearchFixture()),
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
