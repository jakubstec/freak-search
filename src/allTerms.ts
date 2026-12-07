import type { SearchHit, SearchMatch, SearchOptions } from './createIndex';
import { foldText, type FoldOptions } from './originalRanges';

export type IndexedHit = SearchHit & { readonly recordIndex: number };

type Range = SearchMatch['indices'][number];

interface Candidate {
  readonly id: string;
  score: number;
  readonly ranges: Map<string, Range[]>;
}

function mergeRanges(ranges: Range[]): Range[] {
  ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged: Range[] = [];
  for (const range of ranges) {
    const previous = merged[merged.length - 1];
    if (previous && range[0] <= previous[1] + 1) {
      merged[merged.length - 1] = [previous[0], Math.max(previous[1], range[1])];
    } else {
      merged.push(range);
    }
  }
  return merged;
}

export function searchAllTerms(
  query: string,
  { limit, maxScore }: SearchOptions,
  fold: FoldOptions,
  keyNames: readonly string[],
  searchWhole: (term: string, limit?: number) => readonly IndexedHit[],
): IndexedHit[] {
  if (limit === 0) return [];
  const trimmed = query.trim();
  if (trimmed.length === 0) return searchWhole(query, limit).slice(0, limit);
  if (maxScore !== undefined && !(maxScore >= 0)) return [];

  const terms = new Map<string, string>();
  for (const rawTerm of trimmed.split(/\s+/u)) {
    const normalized = foldText(rawTerm, fold);
    if (normalized.length === 0) return [];
    terms.set(normalized, rawTerm);
  }

  const sortedTerms = Array.from(terms)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([, rawTerm]) => rawTerm);
  const firstTerm = sortedTerms[0];
  if (firstTerm === undefined) return [];
  if (sortedTerms.length === 1) {
    const hits = searchWhole(firstTerm, limit);
    const filtered = maxScore === undefined ? hits : hits.filter((hit) => hit.score <= maxScore);
    return filtered.slice(0, limit);
  }

  let first = true;
  let candidates = new Map<number, Candidate>();
  for (const rawTerm of sortedTerms) {
    const intersected = new Map<number, Candidate>();
    for (const hit of searchWhole(rawTerm)) {
      const candidate = first
        ? { id: hit.id, score: 0, ranges: new Map<string, Range[]>() }
        : candidates.get(hit.recordIndex);
      if (candidate === undefined) continue;
      candidate.score += hit.score;
      for (const match of hit.matches) {
        const ranges = candidate.ranges.get(match.key);
        if (ranges === undefined) {
          candidate.ranges.set(match.key, match.indices.slice());
        } else {
          for (const range of match.indices) ranges.push(range);
        }
      }
      intersected.set(hit.recordIndex, candidate);
    }
    if (intersected.size === 0) return [];
    candidates = intersected;
    first = false;
  }

  const ranked = Array.from(candidates, ([recordIndex, candidate]) => ({
    recordIndex,
    score: candidate.score / sortedTerms.length,
    candidate,
  })).filter((hit) => maxScore === undefined || hit.score <= maxScore);
  ranked.sort((a, b) => a.score - b.score || a.recordIndex - b.recordIndex);
  return ranked.slice(0, limit).map(({ recordIndex, candidate, score }) => ({
    id: candidate.id,
    recordIndex,
    score,
    matches: keyNames.flatMap((key) => {
      const ranges = candidate.ranges.get(key);
      return ranges === undefined ? [] : [{ key, indices: mergeRanges(ranges) }];
    }),
  }));
}
