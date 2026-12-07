import type { IndexKey } from './createIndex';

export interface ParsedKey {
  readonly name: string;
  readonly weight: number;
  readonly parts: readonly string[];
}

export function parseKeys(keys: readonly IndexKey[]): ParsedKey[] {
  if (keys.length === 0) throw new Error('keys must contain at least one field');
  const seen = new Set<string>();
  return keys.map((key) => {
    const name = typeof key === 'string' ? key : key.name;
    // `null` is not "omitted". fuse.js rejects it; `??` would index it at weight 1.
    const weight = typeof key === 'string' ? 1 : key.weight === undefined ? 1 : key.weight;
    const parts = typeof name === 'string' ? name.split('.') : [];
    if (typeof name !== 'string' || parts.length === 0 || parts.some((part) => part.length === 0)) {
      throw new Error('key name must be a non-empty path');
    }
    if (seen.has(name)) throw new Error(`duplicate key '${name}'`);
    seen.add(name);
    if (!Number.isFinite(weight) || weight <= 0) {
      throw new Error(`weight for '${name}' must be a finite number greater than 0`);
    }
    return { name, weight, parts };
  });
}

function stringifyScalar(value: number | boolean | bigint): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  // fuse.js `baseToString` keeps the sign of -0. `String(-0)` is "0".
  if (Object.is(value, -0)) return '-0';
  return String(value);
}

export function readField(document: unknown, { name, parts }: ParsedKey): string {
  let current: unknown = document;
  for (let index = 0; index < parts.length; index += 1) {
    if (Array.isArray(current)) {
      throw new Error(`key '${name}' points at an array; this index stores one string per key`);
    }
    if (current == null || typeof current !== 'object') return '';
    current = (current as Record<string, unknown>)[parts[index]!];
  }
  if (current == null) return '';
  if (typeof current === 'string') return current;
  if (typeof current === 'number' || typeof current === 'boolean' || typeof current === 'bigint') {
    return stringifyScalar(current);
  }
  if (Array.isArray(current)) {
    throw new Error(`key '${name}' points at an array; this index stores one string per key`);
  }
  throw new Error(`key '${name}' must be a string, number, boolean, or bigint`);
}

export function readId(id: string, index: number): string {
  if (typeof id !== 'string') throw new Error(`getId must return a string (document ${index})`);
  return id;
}

export interface ProjectedDocuments {
  readonly ids: string[];
  readonly fields: string[][];
}

export function projectDocuments<T>(
  documents: readonly T[],
  getId: (document: T) => string,
  keys: readonly ParsedKey[],
): ProjectedDocuments {
  const ids = documents.map((document, index) => readId(getId(document), index));
  const fields = keys.map((key) => documents.map((document) => readField(document, key)));
  return { ids, fields };
}
