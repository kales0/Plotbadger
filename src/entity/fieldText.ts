// Field values as short plain text, for diffs, tooltips and search, and which fields two versions differ in.

import type { CollectionKey, Entity } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY, MATURITY, RATIONALE_KINDS } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { optionLabel } from '../../shared/options.ts';
import { asRows, asString, asStrings, isEmpty, sameJson } from '../lib/util.ts';

const BASE_LABELS: Record<string, string> = {
  name: 'Name', status: 'Status', tags: 'Tags', branches: 'Branches', rationale: 'Reasoning', links: 'Links',
  images: 'Images', urls: 'Web links', notes: 'Notes', pos: 'Place on the canvas',
};

/** A key nothing has a label for, as words: "openFromStart" and "open_from_start" both read "Open from start". */
function wordsOf(key: string): string {
  const words = key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_\-\s]+/g, ' ').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : key;
}

/** Human label of any top-level key of an entity. A key that is no longer in the schema is spelled out in words. */
export function fieldLabel(type: CollectionKey | undefined, key: string): string {
  const def = type ? COLLECTION_BY_KEY[type] : undefined;
  if (key === 'summary') return def?.summaryLabel ?? 'Summary';
  if (key === 'body') return def?.bodyLabel ?? 'Body';
  return def?.fields.find((f) => f.key === key)?.label ?? (Object.hasOwn(BASE_LABELS, key) ? BASE_LABELS[key] : wordsOf(key));
}

/** Kept by the app itself; never part of what changed. */
export const IGNORED = new Set(['updatedAt', 'updatedBy', 'createdAt', 'createdBy', 'id', 'type']);

/** Top-level keys that differ between two versions, in schema order. */
export function changedFields(before: Entity | null | undefined, after: Entity | null | undefined): string[] {
  const type = (after ?? before)?.type;
  const order = [...BASE_KEYS, ...(type ? COLLECTION_BY_KEY[type]?.fields.map((f) => f.key) ?? [] : [])] as string[];
  const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? 999 : i; };
  return [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
    .filter((k) => !IGNORED.has(k) && !sameJson(before?.[k], after?.[k]))
    .sort((a, b) => rank(a) - rank(b));
}

type Lookup = (id: string) => Entity | undefined;

/** A value nothing describes, in words: the id of an entry as its name, lists and records spelled out, never the raw file. */
function looseText(value: unknown, find: Lookup): string {
  if (typeof value === 'string') return asString(find(value)?.name) || value;
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    return value.every((v) => v === null || typeof v !== 'object')
      ? value.map((v) => looseText(v, find)).join(', ')
      : value.map((v) => `• ${looseText(v, find)}`).join('\n');
  }
  if (value && typeof value === 'object') {
    return Object.entries(value).filter(([, v]) => !isEmpty(v)).map(([k, v]) => `${wordsOf(k)}: ${looseText(v, find)}`).join(' · ');
  }
  return asString(value);
}

function textOf(def: FieldDef, value: unknown, find: Lookup): string {
  if (isEmpty(value)) return '';
  const name = (id: string) => asString(find(id)?.name) || id;
  switch (def.type) {
    case 'select': return optionLabel(def, value);
    case 'ref': return name(asString(value));
    case 'refs': return asStrings(value).map(name).join(', ');
    case 'tags': return asStrings(value).join(', ');
    case 'list': return asStrings(value).map((x) => `• ${x}`).join('\n');
    case 'bool': return value === true ? 'Yes' : 'No';
    case 'objects': return asRows(value).map((row) => `• ${(def.fields ?? [])
      .map((f) => textOf(f, row[f.key], find)).filter(Boolean).join(' · ')}`).join('\n');
    default: return typeof value === 'object' ? JSON.stringify(value) : asString(value);
  }
}

/** Any top-level key of an entity (schema or base field) as readable text. */
export function fieldText(type: CollectionKey | undefined, key: string, value: unknown, find: Lookup): string {
  if (isEmpty(value)) return '';
  const name = (id: unknown) => asString(find(asString(id))?.name) || asString(id);
  const def = type ? COLLECTION_BY_KEY[type]?.fields.find((f) => f.key === key) : undefined;
  if (def) return textOf(def, value, find);
  switch (key) {
    case 'status': return MATURITY.find((m) => m.value === value)?.label ?? asString(value);
    case 'tags': return asStrings(value).join(', ');
    case 'branches': return asStrings(value).map(name).join(', ');
    case 'links': return asRows(value).map((l) => `${asString(l.rel) || 'related to'} ${name(l.to)}${l.note ? ` (${asString(l.note)})` : ''}`).join('\n');
    case 'images': return asRows(value).map((x) => asString(x.caption) || asString(x.src)).join('\n');
    case 'urls': return asRows(value).map((x) => asString(x.title) || asString(x.url)).join('\n');
    case 'notes': return asRows(value).map((x) => `${asString(x.author)}: ${asString(x.text)}${x.resolved ? ' (resolved)' : ''}`).join('\n');
    case 'rationale': {
      const r = value as { seed?: unknown; chain?: unknown };
      return [
        r.seed ? `Seed: ${asString(r.seed)}` : '',
        ...asRows(r.chain).map((s) => `${RATIONALE_KINDS.find((k) => k.value === s.kind)?.label ?? asString(s.kind)}: ${asString(s.text)}`),
      ].filter(Boolean).join('\n');
    }
    // The name and the texts are wording; anything else here is a key the schema does not know.
    default: return typeof value === 'string' && (BASE_KEYS as readonly string[]).includes(key) ? value : looseText(value, find);
  }
}
