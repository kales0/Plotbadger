// What a list page shows and in which order: its state, sorting, grouping and nesting. Pure functions.

import type { Entity, ReviewMark } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import type { CollectionDef, FieldDef } from '../../../shared/schema.ts';
import { optionsIn } from '../../../shared/options.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { asNumber, asString, asStrings } from '../../lib/util.ts';
import { visibleBeats } from '../../story/appearances.ts';
import type { StoryModel } from '../../story/storyModel.ts';
import { reviveFilters } from './filters.ts';
import type { Filter } from './filters.ts';

/** Everything the page's rules are evaluated against. */
export interface Context {
  def: CollectionDef;
  index: BadgerIndex;
  branch: string | null;
  story: StoryModel;
  review: Record<string, ReviewMark>;
  /** Number of entries connected to an entry. */
  linkCount: (id: string) => number;
  now: number;
}

export type LayoutKind = 'list' | 'tree' | 'table' | 'cards';
export interface SortKey { key: string; desc: boolean }

export interface ListState {
  layout: LayoutKind;
  /** '' | 'status' | 'branch' | 'tag' | 'act' | a select, ref or refs field key */
  groupBy: string;
  sort: SortKey;
  then: SortKey | null;
  filters: Filter[];
  /** Table columns, or null for the usual ones. */
  columns: string[] | null;
}

export interface SavedView { id: string; name: string; state: ListState }

// ───────────────────────── small readers ─────────────────────────

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const nameOf = (e: Entity | undefined): string => asString(e?.name);
export const compareNames = (a: Entity, b: Entity): number => collator.compare(nameOf(a), nameOf(b));
export const statusOf = (e: Entity): string => (MATURITY.some((m) => m.value === e.status) ? asString(e.status) : 'seed');
/** "3 beats", "1 lore fact": plural collection titles such as "Lore" or "Timeline" do not count things. */
export function countOf(def: CollectionDef, n: number): string {
  const one = def.singular.toLowerCase();
  return `${n} ${n === 1 ? one : def.key === 'branches' ? 'branches' : `${one}s`}`;
}

export const fieldOf = (def: CollectionDef, key: string): FieldDef | undefined => def.fields.find((f) => f.key === key);

/** The `state` field of a collection whose entries are worked through: open, done and so on. Its rows show it in place of the maturity. */
export function stateField(def: CollectionDef): FieldDef | undefined {
  return def.fields.find((f) => f.key === 'state' && f.type === 'select');
}

/** The `parent` field, when the collection nests within itself. */
export function treeField(def: CollectionDef): FieldDef | undefined {
  return def.fields.find((f) => f.key === 'parent' && f.type === 'ref' && Array.isArray(f.to) && f.to.includes(def.key));
}

const PLACED_BY_USE = ['characters', 'factions', 'locations'];

/** Can entries of this collection be placed in the story at all? */
export function hasStoryOrder(def: CollectionDef): boolean {
  return def.key === 'beats' || PLACED_BY_USE.includes(def.key)
    || def.fields.some((f) => (f.type === 'ref' || f.type === 'refs') && Array.isArray(f.to) && f.to.includes('beats'));
}

/** The beat that places an entry in the story: the one it names, else the first one it appears in. */
function anchorBeat(e: Entity, c: Context): string | undefined {
  if (e.type === 'beats') return e.id;
  for (const f of c.def.fields) {
    if (f.type !== 'ref' || !Array.isArray(f.to) || f.to.length !== 1 || f.to[0] !== 'beats') continue;
    const id = asString(e[f.key]);
    if (id && c.story.position.has(id)) return id;
  }
  return visibleBeats(e.id, c.index, c.branch).find((id) => c.story.position.has(id));
}

export function storyPosition(e: Entity, c: Context): number | undefined {
  const beat = anchorBeat(e, c);
  return beat === undefined ? undefined : c.story.position.get(beat);
}

/** Act id an entry falls in, '' when it has no place yet. */
export function actOf(e: Entity, c: Context): string {
  return c.story.actOf.get(anchorBeat(e, c) ?? '') ?? '';
}

// ───────────────────────── sorting ─────────────────────────

type SortKind = 'text' | 'date' | 'option' | 'number' | 'count' | 'story';
export interface SortOption { value: string; label: string; kind: SortKind }

export function sortOptions(def: CollectionDef): SortOption[] {
  const fields = def.fields.flatMap((f): SortOption[] => {
    if (f.type === 'number') return [{ value: f.key, label: f.label, kind: 'number' }];
    if ((f.type === 'select' && f.key !== 'color') || f.type === 'bool') return [{ value: f.key, label: f.label, kind: 'option' }];
    if (f.type === 'ref' || f.type === 'text') return [{ value: f.key, label: f.label, kind: 'text' }];
    return [];
  });
  return [
    { value: 'name', label: 'Name', kind: 'text' },
    ...(hasStoryOrder(def) ? [{ value: 'story', label: 'Story order', kind: 'story' as const }] : []),
    { value: 'updatedAt', label: 'Last changed', kind: 'date' },
    { value: 'createdAt', label: 'Created', kind: 'date' },
    { value: 'status', label: 'Status', kind: 'option' },
    { value: 'connections', label: 'Connections', kind: 'count' },
    ...fields,
  ];
}

/** The direction someone expects when they first pick this: newest first, most connected first. */
export const naturalDesc = (kind: SortKind): boolean => kind === 'date' || kind === 'count';

const DIRECTIONS: Record<SortKind, [string, string]> = {
  text: ['A to Z', 'Z to A'],
  date: ['Oldest first', 'Newest first'],
  option: ['In order', 'Reversed'],
  number: ['Low to high', 'High to low'],
  count: ['Fewest first', 'Most first'],
  story: ['Start to end', 'End to start'],
};
export const directionLabel = (kind: SortKind, desc: boolean): string => DIRECTIONS[kind][desc ? 1 : 0];

type Rank = string | number | undefined;

function ranker(key: string, c: Context): (e: Entity) => Rank {
  switch (key) {
    case 'name': return nameOf;
    case 'status': return (e) => MATURITY.findIndex((m) => m.value === statusOf(e));
    case 'updatedAt': case 'createdAt': return (e) => Date.parse(asString(e[key])) || undefined;
    case 'connections': return (e) => c.linkCount(e.id);
    case 'story': return (e) => storyPosition(e, c);
  }
  const f = fieldOf(c.def, key);
  if (!f) return () => undefined;
  if (f.type === 'number') return (e) => asNumber(e[key]);
  if (f.type === 'bool') return (e) => (e[key] === true ? 0 : 1);
  if (f.type === 'select') {
    const options = optionsIn(f, c.index);
    return (e) => {
      const v = asString(e[key]);
      if (!v) return undefined;
      const i = options.findIndex((o) => o.value === v);
      return i < 0 ? 999 : i;
    };
  }
  if (f.type === 'ref') {
    return (e) => {
      const id = asString(e[key]);
      const to = c.index.byId.get(id);
      // Beats and acts have an order of their own; it means more than their names.
      if (to?.type === 'beats') return c.story.position.get(id) ?? 1e6;
      if (to?.type === 'acts') return actRank(id, c);
      return id ? nameOf(to) || id : undefined;
    };
  }
  return (e) => asString(e[key]) || undefined;
}

const actRank = (id: string, c: Context): number => { const i = c.story.acts.findIndex((a) => a.id === id); return i < 0 ? 999 : i; };

/** Entries without a value go last in either direction. */
function comparator({ key, desc }: SortKey, list: Entity[], c: Context): (a: Entity, b: Entity) => number {
  const rank = ranker(key, c);
  const ranks = new Map(list.map((e) => [e.id, rank(e)]));
  const dir = desc ? -1 : 1;
  return (a, b) => {
    const x = ranks.get(a.id);
    const y = ranks.get(b.id);
    if (x === y) return 0;
    if (x === undefined) return 1;
    if (y === undefined) return -1;
    return dir * (typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y)));
  };
}

export function sortEntities(list: Entity[], s: Pick<ListState, 'sort' | 'then'>, c: Context): Entity[] {
  const first = comparator(s.sort, list, c);
  const second = s.then ? comparator(s.then, list, c) : null;
  return [...list].sort((a, b) => first(a, b) || second?.(a, b) || compareNames(a, b) || (a.id < b.id ? -1 : 1));
}

// ───────────────────────── grouping ─────────────────────────

export function groupOptions(def: CollectionDef): { value: string; label: string }[] {
  return [
    { value: 'status', label: 'Status' },
    ...(def.key === 'branches' ? [] : [{ value: 'branch', label: 'Branch' }]),
    { value: 'tag', label: 'Tag' },
    ...(hasStoryOrder(def) ? [{ value: 'act', label: 'Act' }] : []),
    ...def.fields.filter((f) => ((f.type === 'select' && f.key !== 'color') || f.type === 'ref' || f.type === 'refs') && f.key !== 'act')
      .map((f) => ({ value: f.key, label: f.label })),
  ];
}

/** Groups an entry belongs to. '' = none. An entry with several values is listed under each of them. */
function groupValues(e: Entity, key: string, c: Context): string[] {
  const many = (v: string[]) => (v.length ? [...new Set(v)] : ['']);
  switch (key) {
    case 'status': return [statusOf(e)];
    case 'branch': return many(asStrings(e.branches));
    case 'tag': return many(asStrings(e.tags));
    case 'act': return [actOf(e, c)];
    default: return fieldOf(c.def, key)?.type === 'refs' ? many(asStrings(e[key])) : [asString(e[key])];
  }
}

export interface Group { key: string; value: string; items: Entity[] }

/** The `key` of every group an entry is listed under, as `groupEntities` names them. */
export function groupKeysOf(e: Entity, key: string, c: Context): string[] {
  return key ? groupValues(e, key, c).map((v) => v || '-none') : [];
}

/** Groups in a meaningful order: option order, story order or name order; "none" last (branches: shared first). */
export function groupEntities(list: Entity[], key: string, c: Context, withEmptyActs = false): Group[] {
  if (!key) return [{ key: 'all', value: '', items: list }];
  const groups = new Map<string, Entity[]>();
  if (withEmptyActs && key === 'act' && c.def.key === 'beats') for (const a of c.story.acts) if (a.id) groups.set(a.id, []);
  for (const e of list) for (const v of groupValues(e, key, c)) {
    const items = groups.get(v);
    if (items) items.push(e);
    else groups.set(v, [e]);
  }
  const field = fieldOf(c.def, key);
  const options = key === 'status' ? MATURITY.map((m) => m.value as string) : field?.type === 'select' ? optionsIn(field, c.index).map((o) => o.value) : undefined;
  const rank = (v: string): Rank => {
    if (options) { const i = options.indexOf(v); return i < 0 ? 999 : i; }
    const to = c.index.byId.get(v);
    if (to?.type === 'acts') return actRank(v, c);
    if (to?.type === 'beats') return c.story.position.get(v) ?? 1e6;
    return nameOf(to) || v;
  };
  return [...groups]
    .map(([v, items]) => ({ key: v || '-none', value: v, items, rank: rank(v) }))
    .sort((a, b) => {
      if (!a.value || !b.value) return (Number(!a.value) - Number(!b.value)) * (key === 'branch' ? -1 : 1);
      if (typeof a.rank === 'number' && typeof b.rank === 'number') return a.rank - b.rank;
      return collator.compare(String(a.rank), String(b.rank));
    });
}

/** Fields a new entry needs so that it lands in this group. */
export function groupPreset(key: string, value: string, def: CollectionDef): Partial<Entity> {
  if (!key || !value) return {};
  if (key === 'status') return { status: value as Entity['status'] };
  if (key === 'branch') return { branches: [value] };
  if (key === 'tag') return { tags: [value] };
  if (key === 'act') return def.key === 'beats' ? { act: value } : {};
  return { [key]: fieldOf(def, key)?.type === 'refs' ? [value] : value };
}

// ───────────────────────── nesting ─────────────────────────

export interface TreeRow {
  entity: Entity;
  depth: number;
  /** undefined = nothing inside. */
  open: boolean | undefined;
  /** Shown only because something inside it matches. */
  context: boolean;
}

/**
 * Entries nested by `parent`, flattened to rows. `all` is every entry in display order; the ones not in
 * `shown` appear only as the way to something that is. Loops are cut; an unknown parent makes a root.
 */
export function treeRows(all: Entity[], shown: ReadonlySet<string>, closed: ReadonlySet<string>): TreeRow[] {
  const byId = new Map(all.map((e) => [e.id, e]));
  const kids = new Map<string, Entity[]>();
  const roots: Entity[] = [];
  for (const e of all) {
    const parent = asString(e.parent);
    if (!parent || parent === e.id || !byId.has(parent)) roots.push(e);
    else { const list = kids.get(parent); if (list) list.push(e); else kids.set(parent, [e]); }
  }
  const seen = new Set<string>();
  /** Rows for one entry and what is inside it, or none when nothing there is wanted. */
  const grow = (e: Entity, depth: number): TreeRow[] => {
    seen.add(e.id);
    const inside = (kids.get(e.id) ?? []).filter((k) => !seen.has(k.id)).flatMap((k) => (seen.has(k.id) ? [] : grow(k, depth + 1)));
    if (!shown.has(e.id) && !inside.length) return [];
    const open = inside.length ? !closed.has(e.id) : undefined;
    return [{ entity: e, depth, open, context: !shown.has(e.id) }, ...(open ? inside : [])];
  };
  const rows = roots.flatMap((e) => grow(e, 0));
  for (const e of all) if (!seen.has(e.id)) rows.push(...grow(e, 0));
  return rows;
}

// ───────────────────────── state ─────────────────────────

export function defaultState(def: CollectionDef): ListState {
  const d = def.listDefaults ?? {};
  const raw = d.sort ?? 'name';
  return {
    layout: d.layout ?? 'list',
    groupBy: d.groupBy ?? '',
    sort: { key: raw.replace(/^-/, ''), desc: raw.startsWith('-') },
    then: null,
    filters: [],
    columns: null,
  };
}

const LAYOUTS: LayoutKind[] = ['list', 'tree', 'table', 'cards'];

/** Saved choices may come from an older version of the schema, or be damaged: keep what still makes sense. */
export function reviveState(saved: unknown, def: CollectionDef): ListState {
  const base = defaultState(def);
  if (!saved || typeof saved !== 'object') return base;
  const s = saved as Partial<Record<keyof ListState, unknown>>;
  const sorts = sortOptions(def);
  const sortKey = (v: unknown): SortKey | null => {
    const k = v && typeof v === 'object' ? (v as Partial<SortKey>) : undefined;
    return k && sorts.some((o) => o.value === k.key) ? { key: asString(k.key), desc: k.desc === true } : null;
  };
  const layout = LAYOUTS.find((l) => l === s.layout) ?? base.layout;
  const groupBy = s.groupBy === '' || groupOptions(def).some((o) => o.value === s.groupBy) ? asString(s.groupBy) : base.groupBy;
  return {
    layout: layout === 'tree' && !treeField(def) ? 'list' : layout,
    groupBy,
    sort: sortKey(s.sort) ?? base.sort,
    then: sortKey(s.then),
    filters: reviveFilters(s.filters, def),
    columns: Array.isArray(s.columns) ? asStrings(s.columns).filter((k) => columnOptions(def).some((o) => o.value === k)) : null,
  };
}

export function reviveViews(saved: unknown, def: CollectionDef): SavedView[] {
  if (!Array.isArray(saved)) return [];
  return saved.filter((v): v is SavedView => !!v && typeof v === 'object' && !!asString(v.id))
    .map((v) => ({ id: asString(v.id), name: asString(v.name) || 'View', state: reviveState(v.state, def) }));
}

// ───────────────────────── table columns ─────────────────────────

export function columnOptions(def: CollectionDef): { value: string; label: string }[] {
  return [
    { value: 'summary', label: def.summaryLabel ?? 'Summary' },
    ...def.fields.map((f) => ({ value: f.key, label: f.label })),
    { value: 'status', label: 'Status' },
    ...(def.key === 'branches' ? [] : [{ value: 'branches', label: 'Branches' }]),
    { value: 'tags', label: 'Tags' },
    { value: 'connections', label: 'Connections' },
    ...(hasStoryOrder(def) ? [{ value: 'story', label: 'In the story' }] : []),
    { value: 'updatedAt', label: 'Last changed' },
    { value: 'createdAt', label: 'Created' },
  ];
}

export function columnsOf(s: ListState, def: CollectionDef): string[] {
  if (s.columns) return s.columns;
  const facts = def.fields.filter((f) => f.card && f.key !== s.groupBy).map((f) => f.key).slice(0, 5);
  return ['summary', ...facts, 'status', 'connections', 'updatedAt'];
}
