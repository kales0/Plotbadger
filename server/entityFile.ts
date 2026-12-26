// Reading and writing one entity (or project.json) as a file, and comparing two versions of it.

import path from 'node:path';
import type { CollectionKey, Entity, Project } from '../shared/types.ts';
import { COLLECTION_BY_KEY } from '../shared/schema.ts';
import { isEmptyValue, normalizeEntity, normalizeProject, validateEntity, validateProject } from '../shared/validate.ts';
import { contentHash, readTextFile, stableStringify } from './fsutil.ts';

export type ReadResult<T> =
  | { state: 'ok'; value: T; hash: string }
  | { state: 'missing' }
  | { state: 'bad'; message: string };

function readJsonFile<T>(file: string, validate: (raw: unknown) => string[], normalize: (raw: Record<string, unknown>) => T): ReadResult<T> {
  let raw: unknown;
  try {
    const content = readTextFile(file);
    if (!content.trim()) return { state: 'bad', message: 'the file is empty' };
    raw = JSON.parse(content);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing' };
    return { state: 'bad', message: err instanceof SyntaxError ? `not valid JSON: ${err.message}` : (err as Error).message };
  }
  const problems = validate(raw);
  if (problems.length) return { state: 'bad', message: problems.join('; ') };
  const value = normalize(raw as Record<string, unknown>);
  return { state: 'ok', value, hash: contentHash(value) };
}

export function readEntityFile(file: string, type: string): ReadResult<Entity> {
  const id = path.basename(file, '.json');
  return readJsonFile(file, (raw) => validateEntity(raw, id, type), normalizeEntity);
}

export function readProjectFile(file: string): ReadResult<Project> {
  return readJsonFile(file, validateProject, normalizeProject);
}

const HEAD_KEYS = ['id', 'type', 'name', 'summary', 'status', 'tags', 'branches'];
const TAIL_KEYS = ['body', 'rationale', 'links', 'images', 'urls', 'notes'];
const STAMP_KEYS = ['createdAt', 'createdBy', 'updatedAt', 'updatedBy'];
const PROJECT_KEYS = ['title', 'tagline', 'logline', 'premise', 'setting', 'tone', 'audience', 'year', 'pillars', 'constraints', 'guidance'];

function orderKeys<T extends object>(value: T, first: string[]): T {
  const rec = value as Record<string, unknown>;
  const known = new Set([...first, ...STAMP_KEYS]);
  const unknown = Object.keys(rec).filter((k) => !known.has(k));
  return Object.fromEntries([...first, ...unknown, ...STAMP_KEYS].filter((k) => rec[k] !== undefined).map((k) => [k, rec[k]])) as T;
}

/** Fixed key order keeps diffs small and files easy to scan. */
export function orderEntityKeys(e: Entity): Entity {
  return orderKeys(e, [...HEAD_KEYS, ...COLLECTION_BY_KEY[e.type as CollectionKey].fields.map((f) => f.key), ...TAIL_KEYS]);
}

export function orderProjectKeys(p: Project): Project {
  return orderKeys(p, PROJECT_KEYS);
}

const NOT_CONTENT = new Set(['id', 'type', ...STAMP_KEYS]);

/** Top-level keys whose content differs. Stamps are ignored; absent, null, "" and [] count as the same. */
export function changedFields(before: object | null, after: object | null): string[] {
  const a = (before ?? {}) as Record<string, unknown>;
  const b = (after ?? {}) as Record<string, unknown>;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => {
    if (NOT_CONTENT.has(key) || (isEmptyValue(a[key]) && isEmptyValue(b[key]))) return false;
    return stableStringify(a[key]) !== stableStringify(b[key]);
  });
}
