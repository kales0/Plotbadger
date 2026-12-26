// Plotbadger — folding entries into another of the same collection. Pure: given the entries, planMerge says what
// the staying entry becomes, what changes in every other entry and in the project file, and which parts came from
// both and may disagree. The server writes the plan, `badger merge --dry-run` prints it and the app previews it.

import type { Entity, Link, Note, Project, Rationale } from './types.ts';
import { COLLECTION_BY_KEY, collectionOfId } from './schema.ts';
import type { FieldDef } from './schema.ts';
import { optionLabel } from './options.ts';
import { stableStringify } from './stable.ts';
import { isEmptyValue, isRecord } from './validate.ts';

type Patch = Record<string, unknown>;

/** A value of a folded entry that lost to the staying entry's own. All three are written for reading. */
export interface NotKept { label: string; kept: string; dropped: string }

export interface MergePlan {
  merged: Entity;
  /** What to change, null removing a key: the staying entry first, then every entry that referred to a folded one. */
  changes: { id: string; patch: Patch }[];
  project: Patch | null;
  /** Fields of the staying entry that were empty and now hold the other's value. */
  filled: string[];
  /** Fields that now hold something from both. */
  combined: string[];
  notKept: NotKept[];
  /** Fields that lost a reference, because it led from one merged entry to another. */
  unlinked: string[];
  /** The other entries that now refer to the staying one. */
  repointed: string[];
  /** One sentence for each part that came from both entries and may not agree. */
  review: string[];
  /** The request that asks for those parts to be looked at. Null when there are none. */
  request: { name: string; summary: string; state: 'open'; targets: string[] } | null;
}

/** Who merges and when, for the note left on the staying entry. */
export interface MergeStamp { author: string; at: string; newId: () => string }

/** What the server answers after a merge or its undo, for a client to take in at once. */
export interface MergeAnswer {
  entities: Entity[];
  gone: string[];
  project: Project | null;
  /** Names the merge when asking for it to be undone. */
  undo?: string;
}

/** Why these entries cannot be merged, if they cannot. */
export function mergeRefusal(stays: string, goes: string[]): string | undefined {
  if (!goes.length) return 'A merge needs two entries';
  if (goes.includes(stays)) return `"${stays}" cannot be merged with itself`;
  const home = collectionOfId(stays);
  const other = goes.find((id) => collectionOfId(id) !== home);
  if (!other) return undefined;
  const place = (id: string): string => `"${id}" is in ${collectionOfId(id)?.key ?? 'no collection'}`;
  return `${place(stays)} and ${place(other)}. Only entries of the same collection can be merged`;
}

const STAMPS = new Set(['createdAt', 'createdBy', 'updatedAt', 'updatedBy']);
/** Always the staying entry's own. */
const KEPT = new Set(['id', 'type', 'name', 'status', ...STAMPS]);

const LINKS: FieldDef = { key: 'links', label: 'Links', type: 'objects', fields: [{ key: 'to', label: 'To', type: 'ref' }] };
const BASE: Record<string, FieldDef> = {
  tags: { key: 'tags', label: 'Tags', type: 'tags' },
  links: LINKS,
  images: { key: 'images', label: 'Images', type: 'objects' },
  urls: { key: 'urls', label: 'Web links', type: 'objects' },
  notes: { key: 'notes', label: 'Notes', type: 'objects' },
};

const same = (a: unknown, b: unknown): boolean => stableStringify(a) === stableStringify(b);
const isBlank = (v: unknown): boolean => isEmptyValue(v) || (typeof v === 'string' && !v.trim());
const listOf = (v: unknown): unknown[] => (Array.isArray(v) ? v : isBlank(v) ? [] : [v]);
const fieldsOf = (e: Entity): FieldDef[] => COLLECTION_BY_KEY[e.type]?.fields ?? [];

/** Rows that are about the entry their first field names (a relationship, a suspect), not lines of a script or steps. */
const subjectOf = (def: FieldDef): FieldDef | undefined => (def.fields?.[0]?.type === 'ref' ? def.fields[0] : undefined);

// ───────────── re-pointing ─────────────

interface Repoint {
  from: string;
  to: string;
  /** Ids that would make the entry refer to itself: such references are removed. */
  self: ReadonlySet<string>;
  /** Told the key of a field each time one is. */
  onSelf?: (key: string) => void;
}

/** The value with references moved. The same object when there was nothing to move; undefined for a removed reference. */
function repointField(def: FieldDef, value: unknown, r: Repoint, key = def.key): unknown {
  if (def.type === 'ref' || def.type === 'refs') {
    if (typeof value === 'string') {
      if (r.self.has(value)) { r.onSelf?.(key); return undefined; }
      return value === r.from ? r.to : value;
    }
    if (!Array.isArray(value) || !value.some((v) => v === r.from || r.self.has(v))) return value;
    const out: unknown[] = [];
    for (const v of value) {
      if (r.self.has(v)) { r.onSelf?.(key); continue; }
      const next = v === r.from ? r.to : v;
      if (next !== r.to || !out.includes(next)) out.push(next);
    }
    return out;
  }
  if (def.type !== 'objects' || !Array.isArray(value)) return value;

  const subject = subjectOf(def);
  const rows: { row: unknown; moved: boolean }[] = [];
  let changed = false;
  for (const row of value as unknown[]) {
    if (!isRecord(row)) { rows.push({ row, moved: false }); continue; }
    const next = { ...row };
    let moved = false;
    for (const sub of def.fields ?? []) {
      const v = repointField(sub, row[sub.key], r, key);
      if (v === row[sub.key]) continue;
      moved = true;
      if (v === undefined) delete next[sub.key];
      else next[sub.key] = v;
    }
    changed ||= moved;
    if (moved && subject && next[subject.key] === undefined) continue;
    // Two rows about the entries that were merged can now say the same. Repeated lines of a script stay.
    if (subject && rows.some((x) => (x.moved || moved) && same(x.row, next))) { changed = true; continue; }
    rows.push({ row: moved ? next : row, moved });
  }
  return changed ? rows.map((x) => x.row) : value;
}

/** Moves [[from]] and [[from|label]] in every text inside a value. The same object when there are none. */
function repointMentions<T>(value: T, r: Repoint): T {
  if (typeof value === 'string') {
    if (!value.includes(`[[${r.from}`)) return value;
    return value.replace(new RegExp(`\\[\\[${r.from}(\\|[^\\]]*)?\\]\\]`, 'g'), (_, label?: string) => `[[${r.to}${label ?? ''}]]`) as T;
  }
  if (Array.isArray(value)) {
    const next = value.map((v) => repointMentions(v, r));
    return next.some((v, i) => v !== value[i]) ? next as T : value;
  }
  if (!isRecord(value)) return value;
  const next = Object.entries(value).map(([k, v]) => [k, repointMentions(v, r)] as const);
  return next.some(([k, v]) => v !== value[k]) ? Object.fromEntries(next) as T : value;
}

function repointEntity(e: Entity, r: Repoint): Entity {
  const next: Patch = { ...e };
  for (const def of [...fieldsOf(e), LINKS, { key: 'branches', label: 'Branches', type: 'refs' } as FieldDef]) {
    if (!(def.key in next)) continue;
    const value = repointField(def, next[def.key], r);
    if (value === undefined) delete next[def.key];
    else next[def.key] = value;
  }
  for (const key of Object.keys(next)) if (key !== 'id' && key !== 'type' && !STAMPS.has(key)) next[key] = repointMentions(next[key], r);
  const keys = Object.keys(e);
  return keys.length === Object.keys(next).length && keys.every((k) => next[k] === e[k]) ? e : next as Entity;
}

// ───────────── combining two entries ─────────────

function short(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  return [...line].length > 90 ? `${[...line].slice(0, 89).join('').trimEnd()}…` : line;
}

function joinText(parts: unknown[]): string {
  const out: string[] = [];
  for (const part of parts) {
    if (typeof part !== 'string' || !part.trim() || out.some((x) => x.trim() === part.trim())) continue;
    out.push(out.length ? part.replace(/^(?:[^\S\n]*\n)+/, '') : part);
  }
  return out.map((x, i) => (i < out.length - 1 ? x.trimEnd() : x)).join('\n\n');
}

function union(def: FieldDef, a: unknown[], b: unknown[]): unknown[] {
  const keyOf = (v: unknown): string => (typeof v === 'string' ? (def.type === 'refs' ? v : v.trim().toLowerCase()) : stableStringify(v));
  const seen = new Set<string>();
  return [...a, ...b].filter((v) => !seen.has(keyOf(v)) && seen.add(keyOf(v)));
}

interface Report { filled: Set<string>; combined: Set<string>; unlinked: Set<string>; notKept: NotKept[]; review: string[] }

/** Both entries with their references to each other already moved. Returns the staying entry with the other folded in. */
function combine(stays: Entity, goes: Entity, nameOf: (id: string) => string, stamp: MergeStamp, report: Report): Entity {
  const def = COLLECTION_BY_KEY[stays.type];
  const from = goes.name === stays.name ? goes.id : goes.name;
  const next: Patch = { ...stays };
  const lost: NotKept[] = [];
  const review: string[] = [];

  /** Settles the easy cases: true when one side has nothing, or both have the same. */
  const settled = (key: string): boolean => {
    if (isBlank(goes[key])) return true;
    if (isBlank(stays[key])) { next[key] = goes[key]; report.filled.add(key); return true; }
    return same(stays[key], goes[key]);
  };
  const put = (key: string, value: unknown): void => {
    if (!same(next[key], value)) { next[key] = value; report.combined.add(key); }
  };
  const readable = (f: FieldDef | undefined, v: unknown): string => {
    if (f?.type === 'ref' && typeof v === 'string') return nameOf(v);
    if (f?.type === 'select') return optionLabel(f, v);
    return typeof v === 'boolean' ? (v ? 'Yes' : 'No') : typeof v === 'object' ? JSON.stringify(v) : String(v).trim();
  };
  const choose = (label: string, a: string, b: string): void => {
    if (a === b) return;
    lost.push({ label, kept: a, dropped: b });
    review.push(`${label}: "${short(a)}" was kept and "${short(b)}" from ${from} was not.`);
  };

  const rows = (f: FieldDef): void => {
    const [mine, theirs] = [listOf(stays[f.key]), listOf(goes[f.key])];
    const added = theirs.filter((row) => !mine.some((x) => same(x, row)));
    if (!added.length) return;
    put(f.key, [...mine, ...added]);
    const subject = subjectOf(f);
    const about = (list: unknown[]): string[] => (subject ? list.flatMap((x) => (isRecord(x) && typeof x[subject.key] === 'string' ? [x[subject.key] as string] : [])) : []);
    const shared = [...new Set(about(added))].filter((id) => about(mine).includes(id)).map(nameOf);
    if (shared.length) review.push(`${f.label}: both entries have a row about ${shared.join(', ')}.`);
    else if (f.fields && f !== LINKS) review.push(`${f.label}: the rows of both entries were combined.`);
  };

  const field = (key: string, f: FieldDef | undefined): void => {
    if (f?.type === 'objects') { if (!settled(key)) rows(f); return; }
    if (f?.type === 'tags' || f?.type === 'list' || f?.type === 'refs') {
      if (!settled(key)) put(key, union(f, listOf(stays[key]), listOf(goes[key])));
      return;
    }
    if (settled(key) || key === 'pos') return; // pos: where a beat sits on the canvas, nothing anyone wrote
    if (f?.type === 'longtext' && typeof stays[key] === 'string' && typeof goes[key] === 'string') {
      if ((stays[key] as string).trim() === (goes[key] as string).trim()) return;
      put(key, joinText([stays[key], goes[key]]));
      review.push(`${f.label}: the text of both entries was joined.`);
    } else choose(f?.label ?? key, readable(f, stays[key]), readable(f, goes[key]));
  };

  // The other summary goes into the body, ahead of the other body.
  const bodyLabel = def?.bodyLabel ?? 'Body';
  const second = !settled('summary') && String(stays.summary).trim() !== String(goes.summary).trim() ? String(goes.summary) : undefined;
  if (second !== undefined) review.push(`${def?.summaryLabel ?? 'Summary'}: both entries had one, and the one from ${from} was added to ${bodyLabel}.`);
  if (second !== undefined || !settled('body')) {
    const body = joinText([stays.body, second, goes.body]);
    if (body !== joinText([stays.body])) put('body', body);
    if (!isBlank(stays.body) && !isBlank(goes.body) && String(stays.body).trim() !== String(goes.body).trim()) review.push(`${bodyLabel}: the text of both entries was joined.`);
  }

  const known = new Map(fieldsOf(stays).map((f) => [f.key, f]));
  const handled = new Set(['summary', 'body', 'branches', 'rationale', ...KEPT]);
  for (const f of known.values()) field(f.key, f);
  for (const key of Object.keys(goes)) if (!known.has(key) && !handled.has(key)) field(key, BASE[key]);

  // No branches means every version of the story, which already includes the other's.
  if (isBlank(stays.branches) || isBlank(goes.branches)) {
    if (!isBlank(stays.branches)) report.combined.add('branches');
    delete next.branches;
  } else put('branches', union({ key: 'branches', label: 'Branches', type: 'refs' }, listOf(stays.branches), listOf(goes.branches)));

  if (!settled('rationale')) {
    const asRationale = (v: unknown): Rationale => (isRecord(v) ? v : { seed: String(v) });
    const [mine, theirs] = [asRationale(stays.rationale), asRationale(goes.rationale)];
    const chain = listOf(mine.chain);
    const added = listOf(theirs.chain).filter((step) => !chain.some((x) => same(x, step)));
    const merged: Patch = { ...theirs, ...mine, seed: isBlank(mine.seed) ? theirs.seed : mine.seed, chain: [...chain, ...added] };
    for (const key of Object.keys(merged)) if (isEmptyValue(merged[key])) delete merged[key];
    put('rationale', merged);
    if (!isBlank(mine.seed) && !isBlank(theirs.seed)) choose('Reasoning seed', String(mine.seed).trim(), String(theirs.seed).trim());
    if (chain.length && added.length) review.push('Reasoning: the steps of both entries were combined.');
  }

  const note: Note = {
    id: stamp.newId(), author: stamp.author, at: stamp.at, kind: 'comment',
    text: [`Merged with ${goes.name} (${goes.id}).`, ...lost.map((x) => `${x.label}: ${x.dropped}`)].join('\n'),
  };
  next.notes = [...listOf(next.notes), note];
  report.notKept.push(...lost);
  report.review.push(...review);
  return next as Entity;
}

// ───────────── the plan ─────────────

function changesBetween(before: object, after: object): Patch {
  const [a, b] = [before as Patch, after as Patch];
  const patch: Patch = {};
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) if (!same(a[key], b[key])) patch[key] = b[key] ?? null;
  return patch;
}

/** Folds `goes`, one after another, into `stays`. `all` is every entry of the project, these included. */
export function planMerge(stays: Entity, goes: Entity[], all: Entity[], project: Project, stamp: MergeStamp): MergePlan {
  const original = new Map(all.map((e) => [e.id, e]));
  const now = new Map(original);
  const nameOf = (id: string): string => { const name = original.get(id)?.name; return name ? `${name} (${id})` : id; };
  const report: Report = { filled: new Set(), combined: new Set(), unlinked: new Set(), notKept: [], review: [] };
  let story = project;

  for (const { id } of goes) {
    const [target, folded] = [now.get(stays.id), now.get(id)];
    if (!target || !folded) continue;
    const ids = { from: id, to: stays.id };
    const onSelf = (key: string): void => { report.unlinked.add(key); };
    const merged = combine(
      repointEntity(target, { ...ids, self: new Set([id]), onSelf }),
      repointEntity(folded, { ...ids, self: new Set([id, stays.id]), onSelf }),
      nameOf, stamp, report,
    );
    now.delete(id);
    const elsewhere: Repoint = { ...ids, self: new Set() };
    for (const [key, e] of now) if (key !== stays.id) now.set(key, repointEntity(e, elsewhere));
    now.set(stays.id, merged);
    story = repointMentions(story, elsewhere);
  }

  const merged = now.get(stays.id) ?? stays;
  const repointed = [...now].filter(([id, e]) => id !== stays.id && e !== original.get(id)).map(([id]) => id);
  const names = goes.map((e) => e.name).join(', ');
  return {
    merged,
    changes: [stays.id, ...repointed].map((id) => ({ id, patch: changesBetween(original.get(id)!, now.get(id)!) })),
    project: story === project ? null : changesBetween(project, story),
    filled: [...report.filled],
    combined: [...report.combined].filter((key) => !report.filled.has(key)),
    notKept: report.notKept,
    unlinked: [...report.unlinked],
    repointed,
    review: report.review,
    request: report.review.length ? {
      name: `Review the merge of ${names} into ${stays.name}`,
      summary: `${names} ${goes.length === 1 ? 'was' : 'were'} merged into ${stays.name}, and the parts listed below came from ${goes.length === 1 ? 'both' : 'more than one of them'} and may not agree.\n\n${report.review.map((x) => `- ${x}`).join('\n')}`,
      state: 'open',
      targets: [stays.id],
    } : null,
  };
}
