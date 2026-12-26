// What the parts of an entry are called and how to read them, and the comparisons behind "what changed".
// Pure functions; used by the review queue, the change detail and the activity view.

import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY, MATURITY, RATIONALE_KINDS } from '../../../shared/schema.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { changedFields, fieldLabel } from '../../entity/index.ts';
import { actorLabel, asRows, asString, isEmpty, sameJson } from '../../lib/util.ts';

/** A collection, or the project page itself. */
export type EntryType = CollectionKey | 'project' | undefined;
export type Lookup = (id: string) => Entity | undefined;

const IGNORED = new Set(['updatedAt', 'updatedBy', 'createdAt', 'createdBy', 'id', 'type']);

const def = (key: string, label: string, type: FieldDef['type'], rest: Partial<FieldDef> = {}): FieldDef => ({ key, label, type, ...rest });
const NAMED = [def('name', 'Name', 'text'), def('text', 'Meaning', 'longtext')];

const PROJECT: Record<string, FieldDef> = {
  title: def('title', 'Title', 'text'),
  tagline: def('tagline', 'Tagline', 'text'),
  logline: def('logline', 'Logline', 'longtext'),
  premise: def('premise', 'Premise', 'longtext'),
  setting: def('setting', 'Setting', 'longtext'),
  tone: def('tone', 'Tone', 'text'),
  audience: def('audience', 'Audience', 'text'),
  year: def('year', 'Year', 'text'),
  pillars: def('pillars', 'Creative pillars', 'objects', { fields: NAMED }),
  constraints: def('constraints', 'Constraints', 'objects', { fields: NAMED }),
  guidance: def('guidance', 'Guidance for agents', 'list'),
};

const BASE: Record<string, FieldDef> = {
  name: def('name', 'Name', 'text'),
  summary: def('summary', 'Summary', 'longtext'),
  body: def('body', 'Body', 'longtext'),
  status: def('status', 'Status', 'select', { options: MATURITY }),
  tags: def('tags', 'Tags', 'tags'),
  branches: def('branches', 'Branches', 'refs', { to: ['branches'] }),
  links: def('links', 'Links', 'objects', { fields: [def('rel', 'Relation', 'text'), def('to', 'To', 'ref', { to: 'any' }), def('note', 'Note', 'longtext')] }),
  urls: def('urls', 'Web links', 'objects', { fields: [def('title', 'Title', 'text'), def('url', 'Address', 'text'), def('note', 'Note', 'longtext')] }),
  notes: def('notes', 'Notes', 'objects', { fields: [
    def('author', 'By', 'text'),
    def('kind', 'Kind', 'select', { options: [{ value: 'comment', label: 'Comment' }, { value: 'suggestion', label: 'Suggestion', hue: 'mint' }, { value: 'question', label: 'Question', hue: 'lilac' }] }),
    def('text', 'Text', 'longtext'),
    def('resolved', 'Resolved', 'bool'),
  ] }),
  images: def('images', 'Images', 'objects', { fields: [def('src', 'File', 'text'), def('caption', 'Caption', 'text')] }),
};

const SEED = def('seed', 'Seed of the reasoning', 'longtext');
const CHAIN = def('chain', 'Reasoning', 'objects', { fields: [def('kind', 'Kind', 'select', { options: RATIONALE_KINDS }), def('text', 'Text', 'longtext')] });

/** Human name of any key of an entry or of the project page. */
export function labelOf(type: EntryType, key: string): string {
  if (key === 'pos') return 'Place on the canvas';
  if (type === 'project') return PROJECT[key]?.label ?? key;
  return fieldLabel(type, key);
}

/** One readable piece of an entry. Most keys are one piece; the reasoning is two. */
export interface Part { key: string; def: FieldDef; read: (e: Entity | null | undefined) => unknown }

const readNotes = (v: unknown) => (Array.isArray(v) ? asRows(v).map((n) => ({ ...n, author: actorLabel(asString(n.author)) })) : v);

function partsOf(type: EntryType, key: string): Part[] {
  if (key === 'rationale' && type !== 'project') {
    const inside = (k: string) => (e: Entity | null | undefined): unknown => {
      const r: unknown = e?.rationale;
      if (typeof r === 'string') return k === 'seed' ? r : undefined;
      return r && typeof r === 'object' ? (r as Record<string, unknown>)[k] : undefined;
    };
    return [{ key: 'rationale.seed', def: SEED, read: inside('seed') }, { key: 'rationale.chain', def: CHAIN, read: inside('chain') }];
  }
  const own = type === 'project' ? PROJECT[key] : (type && COLLECTION_BY_KEY[type]?.fields.find((f) => f.key === key)) || BASE[key];
  const found = own ?? def(key, key, 'longtext');
  return [{ key, def: { ...found, label: labelOf(type, key) }, read: (e) => (key === 'notes' ? readNotes(e?.[key]) : e?.[key]) }];
}

/** Nothing there. Unlike isEmpty, "no" is an answer. */
export const blank = (v: unknown): boolean => v !== false && isEmpty(v);

const equal = (a: unknown, b: unknown): boolean => sameJson(a, b) || (blank(a) && blank(b));

/** The pieces that differ between two versions, in reading order. */
export function changedParts(type: EntryType, before: Entity | null | undefined, after: Entity | null | undefined, fields?: string[]): Part[] {
  const given = (fields ?? []).filter((k) => !IGNORED.has(k));
  const keys = given.length ? given : changedFields(before, after);
  const order = changedFields(null, { ...before, ...after } as Entity);
  return [...new Set(keys)]
    .sort((a, b) => order.indexOf(a) - order.indexOf(b))
    .flatMap((k) => partsOf(type, k))
    .filter((p) => !equal(p.read(before), p.read(after)));
}

const FIRST = ['summary', 'images'];
const LAST = ['body', 'rationale', 'links', 'urls', 'notes', 'tags', 'branches', 'status'];

/** Every filled-in piece of an entry, in the order a person would want to read it. The name is left out. */
export function filledParts(type: EntryType, e: Entity): Part[] {
  const schema = type === 'project' ? Object.keys(PROJECT) : (type && COLLECTION_BY_KEY[type]?.fields.map((f) => f.key)) || [];
  const known = new Set<string>([...BASE_KEYS, ...schema, 'pos']);
  const extra = Object.keys(e).filter((k) => !known.has(k));
  return [...FIRST, ...schema, ...LAST, ...extra]
    .filter((k) => k !== 'name')
    .flatMap((k) => partsOf(type, k))
    .filter((p) => !blank(p.read(e)));
}

const MENTION = /\[\[([a-z]+-[a-z0-9-]+)(?:\|([^\]]*))?\]\]/g;

/** Text with [[id]] mentions shown as names. */
export const withNames = (text: string, find: Lookup): string =>
  text.replace(MENTION, (_, id: string, label?: string) => label?.trim() || asString(find(id)?.name) || id);

// ───────────── comparing lists ─────────────

export type Step<T> =
  | { op: 'same' | 'add' | 'move'; after: T }
  | { op: 'del'; before: T }
  | { op: 'edit'; before: T; after: T };

const words = (s: string): Set<string> => new Set(s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** Two texts share enough words to be the same thing reworded. */
function alike(a: string, b: string): boolean {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return false;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return shared / Math.max(x.size, y.size) >= 0.4;
}

const IDENTITY = ['id', 'key', 'to', 'who', 'src', 'url'];

/** Is this the same row, edited? Decided by whatever names the row, else by its wording. */
function sameThing(a: unknown, b: unknown): boolean {
  if (typeof a === 'string' && typeof b === 'string') return alike(a, b);
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const [x, y] = [a as Record<string, unknown>, b as Record<string, unknown>];
  for (const k of IDENTITY) if (!blank(x[k]) && !blank(y[k])) return sameJson(x[k], y[k]);
  return alike(Object.values(x).map(asString).join(' '), Object.values(y).map(asString).join(' '));
}

/** What happened to each item of a list, in the order of the new list, removed items where they used to be. */
export function diffList<T>(a: T[], b: T[]): Step<T>[] {
  const w = b.length + 1;
  const t = new Uint32Array((a.length + 1) * w);
  const eq = (i: number, j: number) => sameJson(a[i], b[j]);
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    t[i * w + j] = eq(i, j) ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  }
  const steps: Step<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && eq(i, j)) { steps.push({ op: 'same', after: b[j++] }); i++; }
    else if (i < a.length && (j >= b.length || t[(i + 1) * w + j] >= t[i * w + j + 1])) steps.push({ op: 'del', before: a[i++] });
    else steps.push({ op: 'add', after: b[j++] });
  }
  // A removal and an addition of the same thing is really a move or an edit.
  const gone = new Set<Step<T>>();
  const pair = (test: (x: T, y: T) => boolean, make: (x: T, y: T) => Step<T>) => {
    for (const [at, step] of steps.entries()) {
      if (step.op !== 'add') continue;
      const del = steps.find((s): s is { op: 'del'; before: T } => s.op === 'del' && !gone.has(s) && test(s.before, step.after));
      if (del) { gone.add(del); steps[at] = make(del.before, step.after); }
    }
  };
  pair(sameJson, (_, y) => ({ op: 'move', after: y }));
  pair(sameThing, (x, y) => ({ op: 'edit', before: x, after: y }));
  return steps.filter((s) => !gone.has(s));
}
