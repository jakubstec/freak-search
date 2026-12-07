import type { FreakIndexOptions } from './FreakIndex.nitro';

export type ResolvedIndexOptions = FreakIndexOptions;

const defaults: ResolvedIndexOptions = {
  threshold: 0.6,
  minMatchCharLength: 1,
  queryMode: 'whole',
  ignoreDiacritics: true,
  ignoreLocation: true,
  isCaseSensitive: false,
  includeMatches: true,
};

function booleanOption(name: string, value: boolean | undefined, defaultValue: boolean): boolean {
  if (value === undefined) return defaultValue;
  if (typeof value !== 'boolean') throw new Error(`${name} must be a boolean`);
  return value;
}

export function resolveIndexOptions(
  options: Partial<FreakIndexOptions>,
): ResolvedIndexOptions {
  const threshold = options.threshold === undefined ? defaults.threshold : options.threshold;
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1) {
    throw new Error('threshold must be a finite number from 0 to 1');
  }
  const minMatchCharLength = options.minMatchCharLength === undefined ? defaults.minMatchCharLength : options.minMatchCharLength;
  if (!Number.isInteger(minMatchCharLength) || minMatchCharLength < 1 || minMatchCharLength > 0xFFFFFFFF) {
    throw new Error('minMatchCharLength must be an integer from 1 to 4294967295');
  }
  const queryMode = options.queryMode === undefined ? defaults.queryMode : options.queryMode;
  if (queryMode !== 'whole' && queryMode !== 'allTerms') {
    throw new Error("queryMode must be 'whole' or 'allTerms'");
  }
  return {
    threshold,
    minMatchCharLength,
    queryMode,
    ignoreDiacritics: booleanOption('ignoreDiacritics', options.ignoreDiacritics, defaults.ignoreDiacritics),
    ignoreLocation: booleanOption('ignoreLocation', options.ignoreLocation, defaults.ignoreLocation),
    isCaseSensitive: booleanOption('isCaseSensitive', options.isCaseSensitive, defaults.isCaseSensitive),
    includeMatches: booleanOption('includeMatches', options.includeMatches, defaults.includeMatches),
  };
}

export function assertDefaultIndexOptions(options: ResolvedIndexOptions): void {
  for (const name of Object.keys(defaults) as (keyof ResolvedIndexOptions)[]) {
    if (options[name] !== defaults[name]) {
      throw new Error(`${name} requires a native index with configure support`);
    }
  }
}
