// Plotbadger — shape validation for entities and the project file. Pure; also imported by the client.
// A non-empty result means "do not load / do not write this": the messages are read by agents, so
// each one says what is wrong and what is expected. Unknown keys are always allowed.

import type { CollectionKey, Entity, Project } from './types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS, ID_PATTERN, MATURITY, RATIONALE_KINDS, collectionOfId } from './schema.ts';
import type { FieldDef } from './schema.ts';

type Rec = Record<string, unknown>;

export function isRecord(v: unknown): v is Rec {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** null, undefined, "", [], or an object whose values are all empty. 0 and false are values. */
export function isEmptyValue(v: unknown): boolean {
  if (v === null || v === undefined || v === '') return true;
  if (Array.isArray(v)) return v.length === 0;
  if (isRecord(v)) return Object.values(v).every(isEmptyValue);
  return false;
}

const MAX_TASK = 120;

/** An agent's description of what it is doing, as one short line of plain text. Undefined when there is nothing usable. */
export function cleanTask(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const line = v.replace(/[^\p{L}\p{M}\p{N}\p{P}\p{S}]+/gu, ' ').trim();
  return [...line].slice(0, MAX_TASK).join('').trim() || undefined;
}

function describe(v: unknown): string {
  if (Array.isArray(v)) return 'a list';
  if (isRecord(v)) return 'an object';
  return `${typeof v} ${JSON.stringify(v)}`;
}

function checkString(v: unknown, path: string, out: string[]): void {
  if (v != null && typeof v !== 'string') out.push(`"${path}" must be text, got ${describe(v)}`);
}

function checkStringList(v: unknown, path: string, out: string[]): void {
  if (v == null) return;
  if (!Array.isArray(v)) { out.push(`"${path}" must be a list of strings, got ${describe(v)}`); return; }
  v.forEach((x, i) => { if (typeof x !== 'string') out.push(`"${path}[${i}]" must be text, got ${describe(x)}`); });
}

function checkRows(v: unknown, path: string, out: string[], checkRow: (row: Rec, path: string) => void): void {
  if (v == null) return;
  if (!Array.isArray(v)) { out.push(`"${path}" must be a list of objects, got ${describe(v)}`); return; }
  v.forEach((row, i) => {
    if (isRecord(row)) checkRow(row, `${path}[${i}]`);
    else out.push(`"${path}[${i}]" must be an object, got ${describe(row)}`);
  });
}

function checkField(def: FieldDef, v: unknown, path: string, out: string[]): void {
  if (v == null) return;
  switch (def.type) {
    case 'text': case 'longtext': case 'select': checkString(v, path, out); break;
    case 'ref': if (typeof v !== 'string') out.push(`"${path}" must be one entity id, got ${describe(v)}`); break;
    case 'tags': case 'list': case 'refs': checkStringList(v, path, out); break;
    case 'number': if (typeof v !== 'number' || !Number.isFinite(v)) out.push(`"${path}" must be a number, got ${describe(v)}`); break;
    case 'bool': if (typeof v !== 'boolean') out.push(`"${path}" must be true or false, got ${describe(v)}`); break;
    case 'objects':
      checkRows(v, path, out, (row, p) => { for (const sub of def.fields ?? []) checkField(sub, row[sub.key], `${p}.${sub.key}`, out); });
      break;
  }
}

function checkRequired(row: Rec, key: string, path: string, out: string[]): void {
  if (typeof row[key] !== 'string' || !row[key]) out.push(`"${path}.${key}" is required and must be text`);
}

/** Problems that stop this from being a usable entity. fileId / fileType: what the file path says it should be. */
export function validateEntity(raw: unknown, fileId?: string, fileType?: string): string[] {
  if (!isRecord(raw)) return ['the file must contain one JSON object'];
  const out: string[] = [];
  const { id, type } = raw;

  if (typeof id !== 'string' || !id) out.push(`"id" is missing${fileId ? ` (expected "${fileId}")` : ''}`);
  else if (!ID_PATTERN.test(id)) out.push(`"id" ${JSON.stringify(id)} is not valid: use <prefix>-<slug> with lowercase letters, digits and single dashes`);
  else if (fileId !== undefined && id !== fileId) out.push(`"id" is "${id}" but the file is named "${fileId}.json"; they must match`);

  if (typeof type !== 'string' || !type) out.push(`"type" is missing${fileType ? ` (expected "${fileType}")` : ''}`);
  else if (!Object.hasOwn(COLLECTION_BY_KEY, type)) out.push(`"type" "${type}" is not a collection (${COLLECTION_KEYS.join(', ')})`);
  else if (fileType !== undefined && type !== fileType) out.push(`"type" is "${type}" but the file is in the "${fileType}" folder; they must match`);
  else if (typeof id === 'string' && ID_PATTERN.test(id) && collectionOfId(id)?.key !== type) {
    out.push(`"id" "${id}" must start with "${COLLECTION_BY_KEY[type as CollectionKey].prefix}-" because its type is "${type}"`);
  }

  if (typeof raw.name !== 'string' || !raw.name.trim()) out.push('"name" is missing');

  for (const key of ['summary', 'body', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy']) checkString(raw[key], key, out);
  if (raw.status != null && !MATURITY.some((m) => m.value === raw.status)) {
    out.push(`"status" must be one of ${MATURITY.map((m) => m.value).join(', ')}, got ${describe(raw.status)}`);
  }
  checkStringList(raw.tags, 'tags', out);
  checkStringList(raw.branches, 'branches', out);
  checkRows(raw.links, 'links', out, (row, p) => { checkRequired(row, 'to', p, out); checkString(row.rel, `${p}.rel`, out); checkString(row.note, `${p}.note`, out); });
  checkRows(raw.images, 'images', out, (row, p) => { checkRequired(row, 'src', p, out); checkString(row.caption, `${p}.caption`, out); });
  checkRows(raw.urls, 'urls', out, (row, p) => { checkString(row.url, `${p}.url`, out); checkString(row.title, `${p}.title`, out); checkString(row.note, `${p}.note`, out); });
  checkRows(raw.notes, 'notes', out, (row, p) => { for (const k of ['id', 'author', 'at', 'kind', 'text']) checkString(row[k], `${p}.${k}`, out); });

  if (raw.rationale != null) {
    if (!isRecord(raw.rationale)) out.push(`"rationale" must be an object { "seed": "…", "chain": [{ "kind": "because", "text": "…" }] }, got ${describe(raw.rationale)}`);
    else {
      checkString(raw.rationale.seed, 'rationale.seed', out);
      checkRows(raw.rationale.chain, 'rationale.chain', out, (row, p) => {
        checkString(row.text, `${p}.text`, out);
        if (!RATIONALE_KINDS.some((k) => k.value === row.kind)) out.push(`"${p}.kind" must be one of ${RATIONALE_KINDS.map((k) => k.value).join(', ')}, got ${describe(row.kind)}`);
      });
    }
  }

  if (typeof type === 'string' && Object.hasOwn(COLLECTION_BY_KEY, type)) {
    for (const def of COLLECTION_BY_KEY[type as CollectionKey].fields) checkField(def, raw[def.key], def.key, out);
  }
  if (type === 'beats' && raw.pos != null && !(isRecord(raw.pos) && Number.isFinite(raw.pos.x) && Number.isFinite(raw.pos.y))) {
    out.push('"pos" must be { "x": number, "y": number }');
  }
  return out;
}

/** The in-memory form of a valid raw entity: null keys dropped, status defaulted. Never written back by itself. */
export function normalizeEntity(raw: Record<string, unknown>): Entity {
  const e: Rec = {};
  for (const [key, value] of Object.entries(raw)) if (value !== null && value !== undefined) e[key] = value;
  e.status ??= 'seed';
  return e as Entity;
}

export function validateProject(raw: unknown): string[] {
  if (!isRecord(raw)) return ['project.json must contain one JSON object'];
  const out: string[] = [];
  if (typeof raw.title !== 'string' || !raw.title.trim()) out.push('"title" is missing');
  for (const key of ['icon', 'tagline', 'logline', 'premise', 'setting', 'tone', 'audience', 'year', 'updatedAt', 'updatedBy']) checkString(raw[key], key, out);
  for (const key of ['pillars', 'constraints']) {
    checkRows(raw[key], key, out, (row, p) => { checkString(row.name, `${p}.name`, out); checkString(row.text, `${p}.text`, out); });
  }
  checkStringList(raw.guidance, 'guidance', out);
  return out;
}

export function normalizeProject(raw: Record<string, unknown>): Project {
  return Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== null && v !== undefined)) as unknown as Project;
}
