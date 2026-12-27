// Turning a choice of entries into export text. No React here: quickExport.ts uses it from anywhere.

import type { CollectionKey, Entity, Hue, Project } from '../../../shared/types.ts';
import { orderedBeats } from '../../../shared/access.ts';
import { exportBundle } from '../../../shared/export.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex, RefEdge } from '../../../shared/graph.ts';
import { COLLECTIONS, COLLECTION_BY_KEY, slugify } from '../../../shared/schema.ts';
import { asNumber, asString, asStrings } from '../../lib/util.ts';

export interface ExportSettings {
  format: 'markdown' | 'json';
  /** Steps of connected entries added in short form. */
  depth: 0 | 1 | 2;
  includeProject: boolean;
  includeNotes: boolean;
  /** Leave out entries that do not exist in the active branch. */
  branchOnly: boolean;
  includeCut: boolean;
}

export const DEFAULT_SETTINGS: ExportSettings = { format: 'markdown', depth: 0, includeProject: true, includeNotes: false, branchOnly: true, includeCut: false };

/** What a quick pick stands for. It is worked out again whenever the story changes. */
export type PickKind = 'everything' | 'story' | 'act' | 'cast' | 'world' | 'mystery' | 'about' | 'questions' | 'branch';
export interface Pick { kind: PickKind; ref?: string }

export const PICKS: { kind: PickKind; label: string; icon: string; hue: Hue }[] = [
  { kind: 'everything', label: 'Everything', icon: 'Boxes', hue: 'slate' },
  { kind: 'story', label: 'Story so far', icon: 'Workflow', hue: 'lavender' },
  { kind: 'act', label: 'One act', icon: 'Columns3', hue: 'slate' },
  { kind: 'cast', label: 'Cast', icon: 'UserRound', hue: 'peach' },
  { kind: 'world', label: 'Places and lore', icon: 'Globe', hue: 'mint' },
  { kind: 'mystery', label: 'Mystery', icon: 'KeyRound', hue: 'rose' },
  { kind: 'questions', label: 'Open questions', icon: 'CircleHelp', hue: 'lilac' },
  { kind: 'about', label: 'Everything about one entry', icon: 'Waypoints', hue: 'teal' },
  { kind: 'branch', label: 'Only the active branch', icon: 'GitBranch', hue: 'coral' },
];

const TYPES: Partial<Record<PickKind, CollectionKey[]>> = {
  story: ['acts', 'beats'], cast: ['characters', 'factions'], world: ['locations', 'interactables', 'lore', 'terms'], mystery: ['cases', 'secrets', 'clues'],
};

export const nameOf = (index: BadgerIndex, id: string): string => asString(index.byId.get(id)?.name) || id;

/** Whether an entry may appear in an export with these settings. */
export function allows(index: BadgerIndex, settings: ExportSettings, activeBranch: string | null): (e: Entity) => boolean {
  return (e) => (settings.includeCut || e.status !== 'cut') && (!settings.branchOnly || inBranch(e, activeBranch, index));
}

/** The act of a beat, inherited from the beat it is part of. */
function actOf(beat: Entity, index: BadgerIndex): string {
  const seen = new Set<string>();
  let cur: Entity | undefined = beat;
  while (cur && !seen.has(cur.id)) {
    if (asString(cur.act)) return asString(cur.act);
    seen.add(cur.id);
    cur = index.byId.get(asString(cur.parent));
  }
  return '';
}

export function resolvePick(pick: Pick, index: BadgerIndex, activeBranch: string | null): string[] {
  const all = COLLECTIONS.flatMap((c) => index.byType[c.key] ?? []);
  const types = TYPES[pick.kind];
  if (types) return all.filter((e) => types.includes(e.type)).map((e) => e.id);
  const { ref = '' } = pick;
  switch (pick.kind) {
    case 'everything': return all.map((e) => e.id);
    case 'act': return all.filter((e) => e.id === ref || (e.type === 'beats' && actOf(e, index) === ref)).map((e) => e.id);
    case 'about': return index.byId.has(ref) ? [ref] : [];
    case 'questions': return all.filter((e) => e.type === 'questions' && e.state !== 'decided' && e.state !== 'deferred').map((e) => e.id);
    case 'branch': return activeBranch ? all.filter((e) => e.id === activeBranch || asStrings(e.branches).includes(activeBranch)).map((e) => e.id) : [];
    default: return [];
  }
}

/** Short name of a selection, for the file name and for naming a saved one. */
export function describeSelection(pick: Pick | null, ids: string[], index: BadgerIndex, activeBranch: string | null): string {
  if (pick?.kind === 'act' || pick?.kind === 'about') return nameOf(index, pick.ref ?? '');
  if (pick?.kind === 'branch' && activeBranch) return nameOf(index, activeBranch);
  if (pick) return PICKS.find((p) => p.kind === pick.kind)?.label ?? 'Selection';
  if (ids.length === 1) return nameOf(index, ids[0]);
  const types = new Set(ids.map((id) => index.byId.get(id)?.type));
  const only = types.size === 1 ? [...types][0] : undefined;
  return only ? COLLECTION_BY_KEY[only].plural : 'Selection';
}

/** Local calendar day, "2025-04-01". */
export function today(now = Date.now()): string {
  const d = new Date(now);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export const exportFileName = (slug: string, label: string, settings: ExportSettings, day: string): string =>
  `${slug ? `${slug}-` : ''}${slugify(label)}-${day}.${settings.format === 'json' ? 'json' : 'md'}`;

/**
 * The index the exporter walks to find connections. Lines to entries that are left out are dropped, and so
 * is "in branch": the exporter already lists branches, and following it would pull in the whole branch.
 * A branch that was itself chosen still shows what belongs to it.
 */
function connectionIndex(index: BadgerIndex, chosen: Set<string>, allowed: (e: Entity) => boolean): BadgerIndex {
  const ok = (id: string): boolean => { const e = index.byId.get(id); return !e || chosen.has(id) || allowed(e); };
  const keep = (edges: Map<string, RefEdge[]>, end: 'from' | 'to') => new Map([...edges].map(([id, list]) =>
    [id, list.filter((x) => ok(x[end]) && (x.field !== 'branches' || (end === 'from' && chosen.has(id))))]));
  return { ...index, out: keep(index.out, 'to'), in: keep(index.in, 'from') };
}

export interface BuildInput { ids: string[]; index: BadgerIndex; project: Project; settings: ExportSettings; activeBranch: string | null; day: string }

export function buildExport({ ids, index, project, settings, activeBranch, day }: BuildInput): string {
  return exportBundle(ids, connectionIndex(index, new Set(ids), allows(index, settings, activeBranch)), project, {
    format: settings.format, depth: settings.depth, includeNotes: settings.includeNotes, includeProject: settings.includeProject, now: day,
  });
}

// ───────────────────────── the list to choose from ─────────────────────────

export interface TreeLine { e: Entity; depth: number; /** Heading shown above this line when it starts a new group. */ head?: string }

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const byName = (a: Entity, b: Entity) => collator.compare(asString(a.name), asString(b.name));

/** Entries under their `parent`, siblings in the order given. A missing or circular parent leaves them at the top. */
function nest(list: Entity[]): TreeLine[] {
  const known = new Set(list.map((e) => e.id));
  const inside = new Map<string, Entity[]>();
  for (const e of list) {
    const parent = known.has(asString(e.parent)) ? asString(e.parent) : '';
    const siblings = inside.get(parent);
    if (siblings) siblings.push(e); else inside.set(parent, [e]);
  }
  const out: TreeLine[] = [];
  const seen = new Set<string>();
  const walk = (e: Entity, depth: number) => {
    if (seen.has(e.id)) return;
    seen.add(e.id);
    out.push({ e, depth });
    for (const child of inside.get(e.id) ?? []) walk(child, depth + 1);
  };
  for (const e of inside.get('') ?? []) walk(e, 0);
  for (const e of list) walk(e, 0);
  return out;
}

/** One collection in the order it is read: beats as told, places nested, events by date, the rest by name. */
export function orderLines(type: CollectionKey, list: Entity[], index: BadgerIndex): TreeLine[] {
  const sorted = [...list].sort(byName);
  if (type === 'locations') return nest(sorted);
  if (type === 'acts') return sorted.sort((a, b) => (asNumber(a.order) ?? 1e9) - (asNumber(b.order) ?? 1e9)).map((e) => ({ e, depth: 0 }));
  if (type === 'events') return sorted.sort((a, b) => (asNumber(a.year) ?? 1e9) - (asNumber(b.year) ?? 1e9) || (asNumber(a.sort) ?? 0) - (asNumber(b.sort) ?? 0)).map((e) => ({ e, depth: 0 }));
  if (type !== 'beats') return sorted.map((e) => ({ e, depth: 0 }));
  const place = new Map(orderedBeats(index, null).map((b, i) => [b.id, i]));
  sorted.sort((a, b) => (place.get(a.id) ?? 1e9) - (place.get(b.id) ?? 1e9));
  let last: string | undefined;
  return nest(sorted).map((line) => {
    if (line.depth) return line;
    const act = actOf(line.e, index);
    if (act === last) return line;
    last = act;
    return { ...line, head: act ? nameOf(index, act) : 'No act' };
  });
}
