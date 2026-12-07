import type { HybridObject } from 'react-native-nitro-modules';

export type QueryMode = 'whole' | 'allTerms';

export interface FreakIndexOptions {
  readonly threshold: number;
  readonly ignoreDiacritics: boolean;
  readonly ignoreLocation: boolean;
  readonly isCaseSensitive: boolean;
  readonly includeMatches: boolean;
  readonly minMatchCharLength: number;
  readonly queryMode: QueryMode;
}

export interface FreakSearchOptions {
  readonly limit?: number;
  readonly maxScore?: number;
}

export interface FreakMatchRange {
  readonly start: number;
  readonly end: number;
}

export interface FreakFieldMatch {
  readonly key: string;
  readonly indices: FreakMatchRange[];
}

export interface FreakSearchHit {
  readonly id: string;
  readonly score: number;
  readonly matches: FreakFieldMatch[];
}

// Columnar bridge. `fields[key][record]` is one column; `weights[key]` aligns with it.
export interface FreakIndex extends HybridObject<{
  ios: 'c++';
  android: 'c++';
}> {
  // Applies to the object and its worklet calls. Call once before setDocuments.
  configure(options: FreakIndexOptions): void;
  setDocuments(ids: string[], fields: string[][], weights: number[]): void;
  search(query: string, options: FreakSearchOptions): FreakSearchHit[];
  // Bumps the native generation so an in-flight `search` stops and publishes nothing.
  cancel(): void;
  // Replaces the pool. Call before setDocuments; a later call would drop the loaded snapshot.
  setThreadCount(threads: number): void;
  threadCount(): number;
  // Machine id (`iPhone15,2`, `ro.product.model`), not the marketing name.
  deviceModel(): string;
  // Native compile: "Debug" or "Release". Distinct from JS `__DEV__`.
  buildConfiguration(): string;
}
