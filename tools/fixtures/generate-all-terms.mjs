import { readFileSync, writeFileSync } from 'node:fs';
import Fuse from 'fuse.js';

import { DEFAULT_SEARCH_OPTIONS, fuseNormalize } from './generate.mjs';

const manyTerms = Array.from({ length: 34 }, (_, index) => `t${index + 10}`);
const longTerm = 'abcdefghijklmnopqrstuvwxyz0123456789';
const keys = [{ name: 'name', weight: 2 }, { name: 'alias', weight: 1 }];
const documents = [
  { id: 'single', name: 'John' },
  { id: 'single', name: 'Smith' },
  { id: 'paired', name: 'John Smith' },
  { id: 'paired', name: 'John Smith' },
  { id: 'separate', name: 'Smith', alias: 'John' },
  { id: 'unicode', name: 'Jose\u0301Straße', alias: 'Jose\u0301' },
  { id: 'unicode', name: 'José STRASSE', alias: '🔍' },
  { id: 'unicode', name: 'Jose\u0301 STRASSE' },
  { id: 'unicode', name: 'jose strasse' },
  { id: 'long', name: `${manyTerms.join(' ')} ${longTerm}` },
  { id: 'short', name: manyTerms.join(' ') },
  { id: 'reverse-chunks', name: `${manyTerms.join(' ')} ${longTerm.slice(-32)} ${longTerm.slice(0, 32)}` },
  { id: 'blank' },
];

// Explicit, folded-order term lists are independent of the production
// tokenizer. null denotes a raw nonempty term that disappears during folding.
const specs = [
  ['joined_limit', 'smith john', ['john', 'smith'], { threshold: 0 }, { limit: 1 }],
  ['split_and_ties', 'John smith John', ['John', 'smith'], { threshold: 0 }],
  ['fuzzy', 'jhon smitx', ['jhon', 'smitx']],
  ['fuzzy_max_score', 'smitx jhon', ['jhon', 'smitx'], {}, { maxScore: 0.6 }],
  ['location', 'john smith', ['john', 'smith'], { ignoreLocation: false, threshold: 0.04 }],
  ['blank', '\uFEFF\u00A0\u2028', [], {}, { limit: 3, maxScore: -1 }],
  ['vanishing_term', 'john \u0301', null],
  ['punctuation', 'john-smith', ['john-smith'], { threshold: 0 }],
  ['combining_and_expansion', 'STRASSE\uFEFFJose\u0301\u00A0strasse', ['Jose\u0301', 'strasse'], { threshold: 0 }],
  ['unicode_exact_marks', 'strasse Jose\u0301', ['Jose\u0301', 'strasse'], {
    threshold: 0, ignoreDiacritics: false,
  }],
  ['unicode_exact_case', 'STRASSE Jose\u0301', ['Jose\u0301', 'STRASSE'], {
    threshold: 0, isCaseSensitive: true,
  }],
  ['unicode_exact_both', 'STRASSE Jose\u0301', ['Jose\u0301', 'STRASSE'], {
    threshold: 0, isCaseSensitive: true, ignoreDiacritics: false,
  }],
  ['surrogate_and_combining', '🔍 Jose\u0301', ['Jose\u0301', '🔍'], { threshold: 0 }],
  ['minimum', 'john smith', ['john', 'smith'], { threshold: 0, minMatchCharLength: 5 }],
  ['minimum_without_matches', 'john smith', ['john', 'smith'], {
    threshold: 0, minMatchCharLength: 5, includeMatches: false,
  }],
  ['minimum_score_only_hit', 'john smith', ['john', 'smith'], {
    threshold: 0, minMatchCharLength: 4, includeMatches: false,
  }],
  ['many_and_long_terms', [longTerm, ...manyTerms].reverse().join(' '), [longTerm, ...manyTerms], { threshold: 0 }],
];

function sourceRanges(text, normalizedRanges, options) {
  const sources = [];
  let offset = 0;
  for (const point of text) {
    const normalized = fuseNormalize(point, options);
    for (let unit = 0; unit < normalized.length; unit += 1) {
      sources.push(offset + (point.length === 2 ? unit : 0));
    }
    offset += point.length;
  }
  return normalizedRanges.map(([start, end]) => {
    const next = sources.find((source) => source > sources[end]);
    return [sources[start], (next ?? text.length) - 1];
  });
}

function unionRanges(ranges) {
  const units = new Set();
  for (const [start, end] of ranges) {
    for (let unit = start; unit <= end; unit += 1) units.add(unit);
  }
  const spans = [];
  for (const unit of [...units].sort((a, b) => a - b)) {
    const last = spans.at(-1);
    if (last && last[1] + 1 === unit) last[1] = unit;
    else spans.push([unit, unit]);
  }
  return spans;
}

const cases = specs.map(([id, query, terms, overrides = {}, searchOptions = {}]) => {
  const options = { ...DEFAULT_SEARCH_OPTIONS, ...overrides, useTokenSearch: false };
  const fuse = new Fuse(documents, { ...options, keys, includeScore: true });
  const resultSets = terms?.map((term) => new Map(fuse.search(term).map((hit) => [hit.refIndex, hit])));
  const expected = documents.flatMap((document, position) => {
    if (!resultSets) return [];
    const hits = resultSets.map((lookup) => lookup.get(position));
    if (hits.some((hit) => !hit)) return [];

    const score = hits.length === 0 ? 0 : hits.reduce((sum, hit) => sum + hit.score, 0) / hits.length;
    if (hits.length && searchOptions.maxScore !== undefined && score > searchOptions.maxScore) return [];
    const matches = [];
    for (const { name } of keys) {
      const fieldMatches = hits.flatMap((hit) => hit.matches?.filter((match) => match.key === name) ?? []);
      if (fieldMatches.length) {
        const source = document[name];
        const ranges = fieldMatches.flatMap((match) => sourceRanges(source, match.indices, options));
        matches.push({ key: name, indices: unionRanges(ranges) });
      }
    }
    return [{ position, id: document.id, score, matches }];
  }).sort((a, b) => a.score - b.score || a.position - b.position).slice(0, searchOptions.limit);
  return { id, query, options, searchOptions, expected };
});

const rows = cases.map((entry) => `    ${JSON.stringify(entry)}`).join(',\n');
const target = new URL('../../cpp/tests/fixtures/all-terms.json', import.meta.url);
const rendered = `{\n  "fuseVersion": "${Fuse.version}",\n  "corpus": ${JSON.stringify({ kind: 'inline', keys, documents })},\n  "cases": [\n${rows}\n  ]\n}\n`;
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== rendered) {
    throw new Error('all-terms.json is out of date. Run npm --prefix tools/fixtures run generate.');
  }
} else {
  writeFileSync(target, rendered);
}
