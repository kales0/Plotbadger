// Reading the puzzles: what each one needs, what it opens up, and what depends on what. Pure functions over store data.

import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldOption } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { withDescendants } from '../../../shared/access.ts';
import { findCycles } from '../../../shared/checks.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
import { storyOrder, usedBy } from '../mystery/model.ts';
import type { Mystery } from '../mystery/model.ts';

export const DIFFICULTIES: FieldOption[] = COLLECTION_BY_KEY.puzzles.fields.find((f) => f.key === 'difficulty')?.options ?? [];
export const UNLOCKABLE: CollectionKey[] = ['beats', 'locations', 'items', 'puzzles', 'clues', 'secrets'];

export interface PuzzleInfo {
  id: string;
  e: Entity;
  items: string[];         // items it requires
  after: string[];         // puzzles that have to be solved first, whichever side says so
  unlocks: string[];       // what solving it gives, other puzzles included
  steps: number;
  beat?: string;
  location?: string;
  warnings: string[];
}

export type LineKind = 'needs' | 'after' | 'unlocks';
export interface PuzzleLine { source: string; target: string; kind: LineKind }

export interface PuzzleMap extends Pick<Mystery, 'beats' | 'rank' | 'acts' | 'actOf'> {
  puzzles: Map<string, PuzzleInfo>;        // in story order
  things: Map<string, Entity>;             // everything else on the chart
  noSource: Set<string>;                   // items the player has no way to get
  lines: PuzzleLine[];
}

const unique = (list: string[]): string[] => [...new Set(list)];

export function readPuzzles(index: BadgerIndex, branch: string | null): PuzzleMap {
  const story = storyOrder(index, branch);
  const live = (id: string): Entity | undefined => {
    const e = index.byId.get(id);
    return e && e.status !== 'cut' && inBranch(e, branch, index) ? e : undefined;
  };
  const name = (id: string): string => asString(index.byId.get(id)?.name) || id;
  const list = (index.byType.puzzles ?? []).filter((e) => live(e.id));
  const rankOf = (e: Entity): number => story.rank.get(asString(e.beat)) ?? Number.MAX_SAFE_INTEGER;
  list.sort((a, b) => rankOf(a) - rankOf(b) || asString(a.name).localeCompare(asString(b.name)));
  const isPuzzle = new Set(list.map((e) => e.id));

  const puzzles = new Map<string, PuzzleInfo>();
  const things = new Map<string, Entity>();
  const noSource = new Set<string>();
  const lines: PuzzleLine[] = [];
  for (const e of list) {
    const after = unique([...asStrings(e.requiresPuzzles), ...usedBy(index, e.id, 'puzzles', 'unlocks')]).filter((x) => isPuzzle.has(x) && x !== e.id);
    const items = unique(asStrings(e.requiresItems)).filter((x) => live(x)?.type === 'items');
    const unlocks = unique(asStrings(e.unlocks)).filter((x) => x !== e.id && !!live(x));
    puzzles.set(e.id, { id: e.id, e, items, after, unlocks, steps: asRows(e.steps).length, beat: asString(e.beat) || undefined, location: asString(e.location) || undefined, warnings: [] });
  }
  for (const p of puzzles.values()) {
    for (const x of p.items) { things.set(x, index.byId.get(x)!); lines.push({ source: x, target: p.id, kind: 'needs' }); }
    for (const x of p.after) lines.push({ source: x, target: p.id, kind: 'after' });
    for (const x of p.unlocks) if (!isPuzzle.has(x)) { things.set(x, index.byId.get(x)!); lines.push({ source: p.id, target: x, kind: 'unlocks' }); }
  }
  for (const e of things.values()) {
    if (e.type !== 'items') continue;
    const source = asString(e.location) || asString(e.holder) || asString(e.obtainedIn)
      || usedBy(index, e.id, 'puzzles', 'unlocks').some((x) => isPuzzle.has(x)) || usedBy(index, e.id, 'dialogues', 'nodes.gives').some((x) => !!live(x));
    if (!source) noSource.add(e.id);
  }
  for (const p of puzzles.values()) {
    const isStart = [...puzzles.values()].some((o) => o.after.includes(p.id));
    if (!p.unlocks.length && !isStart) p.warnings.push('Unlocks nothing');
    for (const x of p.items) if (noSource.has(x)) p.warnings.push(`Nothing says where the player gets "${name(x)}"`);
  }
  for (const loop of findCycles([...puzzles.keys()], (id) => puzzles.get(id)!.after)) {
    const text = `Can never be solved: ${[...loop, loop[0]].map((x) => `"${name(x)}"`).join(' needs ')}`;
    for (const id of loop) puzzles.get(id)!.warnings.push(text);
  }
  return { ...story, puzzles, things, noSource, lines };
}

// ───────────────────────── following the lines ─────────────────────────

function walk(id: string, step: (id: string) => string[]): Set<string> {
  const seen = new Set([id]);
  const queue = [id];
  for (const cur of queue) for (const x of step(cur)) if (!seen.has(x)) { seen.add(x); queue.push(x); }
  return seen;
}

/** Everything that has to happen before this. */
export const upstream = (m: PuzzleMap, id: string): Set<string> => walk(id, (x) => m.lines.filter((l) => l.target === x).map((l) => l.source));
/** Everything this makes possible. */
export const downstream = (m: PuzzleMap, id: string): Set<string> => walk(id, (x) => m.lines.filter((l) => l.source === x).map((l) => l.target));

// ───────────────────────── filters ─────────────────────────

export interface PuzzleFilters { locations: string[]; acts: string[]; beats: string[]; difficulty: string[]; attention: boolean; leadsTo: string }
export const revivePuzzleFilters = (raw: unknown): PuzzleFilters => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { locations: asStrings(r.locations), acts: asStrings(r.acts), beats: asStrings(r.beats), difficulty: asStrings(r.difficulty), attention: r.attention === true, leadsTo: asString(r.leadsTo) };
};
export const isFiltering = (f: PuzzleFilters): boolean => f.locations.length + f.acts.length + f.beats.length + f.difficulty.length > 0 || f.attention || !!f.leadsTo;

/** Puzzles that pass, in story order. "Leads to" keeps only what comes before the target. */
export function filterPuzzles(m: PuzzleMap, f: PuzzleFilters, search: string, index: BadgerIndex): PuzzleInfo[] {
  const q = search.trim().toLowerCase();
  const places = new Set(f.locations.flatMap((id) => (id ? withDescendants(id, index) : [''])));
  const before = f.leadsTo && (m.puzzles.has(f.leadsTo) || m.things.has(f.leadsTo)) ? upstream(m, f.leadsTo) : null;
  return [...m.puzzles.values()].filter((p) =>
    (!before || before.has(p.id))
    && (!f.locations.length || places.has(p.location ?? ''))
    && (!f.acts.length || f.acts.includes(p.beat && m.rank.has(p.beat) ? m.actOf(p.beat) : ''))
    && (!f.beats.length || f.beats.includes(p.beat ?? ''))
    && (!f.difficulty.length || f.difficulty.includes(asString(p.e.difficulty)))
    && (!f.attention || p.warnings.length > 0)
    && (!q || [p.e.name, p.e.summary, p.e.goal, p.e.solution, p.e.worldLogic, ...p.items.map((x) => m.things.get(x)?.name)].some((t) => asString(t).toLowerCase().includes(q))));
}

/** What to draw for a set of puzzles: them, what they need and what they open. */
export function chartIds(m: PuzzleMap, shown: PuzzleInfo[], f: PuzzleFilters): Set<string> {
  const ids = new Set(shown.map((p) => p.id));
  const before = f.leadsTo && (m.puzzles.has(f.leadsTo) || m.things.has(f.leadsTo)) ? upstream(m, f.leadsTo) : null;
  for (const p of shown) for (const x of [...p.items, ...p.unlocks]) if (m.things.has(x) && (!before || before.has(x))) ids.add(x);
  if (before) ids.add(f.leadsTo);
  return ids;
}
