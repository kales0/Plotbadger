// Moves made by dragging on the outline, kept aside until they are applied. The moves are what is remembered, not
// their result: they are played over the data as it is now, so an edit made meanwhile elsewhere is not lost.
// No React in here.

import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTIONS, COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef } from '../../../shared/schema.ts';
import { buildIndex } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { asStrings, sameJson } from '../../lib/util.ts';
import { actsOf, canBeLoose, placedByAct } from '../../story/loose.ts';
import { planMove, tellingRank } from './model.ts';
import type { Patches, Spot } from './model.ts';

/** Where a loose entry goes: an act (null = no act at all) and its neighbour there. Without one it goes to the end. */
export interface LoosePlace { act: string | null; before?: string; after?: string }

export type Move =
  | { kind: 'beat'; id: string; spot: Spot }
  /** `from` is the act whose list it was dragged out of, null when it was in none. */
  | { kind: 'loose'; id: string; from: string | null; to: LoosePlace }
  | { kind: 'attach'; id: string; beat: string };

/** What is being dragged. `from`: the act whose list it comes out of. */
export type Dragged = { kind: 'beat'; id: string } | { kind: 'loose'; id: string; from: string | null };
export type Drop = { kind: 'beat'; spot: Spot } | { kind: 'loose'; to: LoosePlace } | { kind: 'attach'; beat: string };

export function moveOf(item: Dragged, drop: Drop): Move {
  if (drop.kind === 'attach') return { kind: 'attach', id: item.id, beat: drop.beat };
  if (drop.kind === 'beat') return { kind: 'beat', id: item.id, spot: drop.spot };
  return { kind: 'loose', id: item.id, from: item.kind === 'loose' ? item.from : null, to: drop.to };
}

/** One entry can be listed in several acts, so a row is known by both. */
export const looseKey = (act: string | null, id: string): string => `${act ?? ''}|${id}`;

// ───────────────────────── putting an entry on a beat ─────────────────────────

export interface Attachment {
  field: FieldDef;
  /** Which of the two entries has the field. */
  on: 'entry' | 'beat';
}

const leadsOnlyTo = (f: FieldDef, type: CollectionKey): boolean => Array.isArray(f.to) && f.to.length === 1 && f.to[0] === type;

/**
 * The one field that says "this is in that beat", read from the schema: the entry's own `beat`; else the beat's
 * field named after the collection; else the entry's first reference that can only be a beat (a collection declares
 * where something starts before where it ends). Undefined when nothing connects the two in so many words.
 */
function findAttachment(type: CollectionKey): Attachment | undefined {
  const own = COLLECTION_BY_KEY[type].fields.filter((f) => f.type === 'ref' && leadsOnlyTo(f, 'beats'));
  const named = own.find((f) => f.key === 'beat');
  if (named) return { field: named, on: 'entry' };
  const theirs = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === type && f.type === 'refs' && leadsOnlyTo(f, type));
  if (theirs) return { field: theirs, on: 'beat' };
  return own[0] && { field: own[0], on: 'entry' };
}

const ATTACHMENTS = new Map(COLLECTIONS.filter((c) => c.key !== 'acts' && c.key !== 'beats' && c.key !== 'branches').map((c) => [c.key, findAttachment(c.key)]));

/** How an entry of this collection is put on a beat, if there is a way. */
export const attachmentOf = (type: CollectionKey): Attachment | undefined => ATTACHMENTS.get(type);

/** The patch that puts an entry on a beat. Undefined when it cannot go there; empty when it is there already. */
function planAttach(index: BadgerIndex, id: string, beatId: string): Patches | undefined {
  const e = index.byId.get(id);
  const beat = index.byId.get(beatId);
  const way = e && attachmentOf(e.type);
  if (!way || beat?.type !== 'beats') return undefined;
  const { key } = way.field;
  if (way.on === 'entry') return new Map(e[key] === beatId ? [] : [[id, { [key]: beatId }]]);
  const list = asStrings(beat[key]);
  return new Map(list.includes(id) ? [] : [[beatId, { [key]: [...list, id] }]]);
}

export const canAttach = (index: BadgerIndex, id: string, beat: string): boolean => (planAttach(index, id, beat)?.size ?? 0) > 0;

// ───────────────────────── moving between acts ─────────────────────────

/** Undefined when the entry or the act is not there any more. */
function planLoose(index: BadgerIndex, id: string, from: string | null, to: LoosePlace): Patches | undefined {
  const e = index.byId.get(id);
  if (!e || !canBeLoose(e) || (to.act !== null && index.byId.get(to.act)?.type !== 'acts')) return undefined;
  const patches: Patches = new Map();

  const now = [...new Set(asStrings(e.acts))];
  const acts = to.act === null ? [] : now.includes(to.act) ? now.filter((a) => a === to.act || a !== from)
    : from !== null && now.includes(from) ? now.map((a) => (a === from ? to.act! : a)) : [...now, to.act];
  if (!sameJson(acts, now)) patches.set(id, { acts: acts.length ? acts : null });

  // Acts it has left forget its place in them.
  for (const act of index.byType.acts) {
    const order = asStrings(act.looseOrder);
    if (!order.includes(id) || acts.includes(act.id)) continue;
    const rest = order.filter((x) => x !== id);
    patches.set(act.id, { looseOrder: rest.length ? rest : null });
  }
  if (to.act === null) return patches;

  // Hidden entries (cut, or in another branch) keep their place in the list too.
  const after = placedByAct(withPatches(index, patches)).get(to.act)?.map((x) => x.id) ?? [];
  const list = after.filter((x) => x !== id);
  const at = to.before !== undefined ? list.indexOf(to.before) : to.after !== undefined ? list.indexOf(to.after) + 1 || -1 : -1;
  list.splice(at < 0 ? list.length : at, 0, id);
  if (!sameJson(list, after)) patches.set(to.act, { looseOrder: list });
  return patches;
}

// ───────────────────────── playing the moves ─────────────────────────

/** The same index with some entries changed. Its connections are not worked out again. */
function withPatches(index: BadgerIndex, patches: Patches): BadgerIndex {
  if (!patches.size) return index;
  const byId = new Map(index.byId);
  const byType = { ...index.byType };
  const types = new Set<CollectionKey>();
  for (const [id, patch] of patches) {
    const next = { ...byId.get(id) } as Entity;
    for (const [k, v] of Object.entries(patch)) { if (v === null) delete next[k]; else next[k] = v; }
    byId.set(id, next);
    types.add(next.type);
  }
  for (const type of types) byType[type] = byType[type].map((e) => byId.get(e.id) ?? e);
  return { ...index, byId, byType };
}

function plan(index: BadgerIndex, move: Move): Patches | undefined {
  if (move.kind === 'attach') return planAttach(index, move.id, move.beat);
  if (move.kind === 'loose') return planLoose(index, move.id, move.from, move.to);
  const { act, parent } = move.spot;
  if (index.byId.get(move.id)?.type !== 'beats' || (act && index.byId.get(act)?.type !== 'acts') || (parent && index.byId.get(parent)?.type !== 'beats')) return undefined;
  return planMove(index, tellingRank(index), move.id, move.spot);
}

export interface Staged {
  /** Entries as they will be. Connections are still those of before; see `preview`. */
  index: BadgerIndex;
  /** The moves that still make sense. */
  moves: Move[];
  /** What to save: one patch per entry, with only the values that differ from now. */
  patches: Patches;
}

export function replay(index: BadgerIndex, moves: Move[]): Staged {
  let next = index;
  const valid: Move[] = [];
  const touched = new Map<string, Set<string>>();
  for (const move of moves) {
    const patches = plan(next, move);
    if (!patches) continue;
    valid.push(move);
    next = withPatches(next, patches);
    for (const [id, patch] of patches) {
      const keys = touched.get(id) ?? new Set<string>();
      for (const k of Object.keys(patch)) keys.add(k);
      touched.set(id, keys);
    }
  }
  const patches: Patches = new Map();
  for (const [id, keys] of touched) {
    const before = index.byId.get(id);
    const after = next.byId.get(id);
    const changed = [...keys].filter((k) => !sameJson(before?.[k] ?? null, after?.[k] ?? null));
    if (changed.length) patches.set(id, Object.fromEntries(changed.map((k) => [k, after?.[k] ?? null])));
  }
  return { index: next, moves: valid, patches };
}

/** The whole index as it will be, connections included. */
export const preview = (staged: Staged): BadgerIndex => buildIndex([...staged.index.byId.values()]);

// ───────────────────────── keeping the list of moves short ─────────────────────────

/** What can be seen of the result. Numbers that only renumber the same order do not count. */
function outcome(index: BadgerIndex, moves: Move[]): string {
  const { index: next, patches } = replay(index, moves);
  const fields = [...patches].map(([id, patch]) => JSON.stringify([id, Object.entries(patch).filter(([k]) => k !== 'order' && k !== 'looseOrder').sort(([a], [b]) => a.localeCompare(b))]));
  return JSON.stringify([
    [...tellingRank(next).keys()],
    [...placedByAct(next)].map(([act, list]) => JSON.stringify([act, list.map((e) => e.id)])).sort(),
    fields.filter((f) => !f.endsWith(',[]]')).sort(),
  ]);
}

/** Adds a move. Earlier moves of the same entry go when they no longer matter, and all of them when it is back where it was. */
export function stage(index: BadgerIndex, moves: Move[], move: Move): Move[] {
  const all = [...moves, move];
  const result = outcome(index, all);
  const others = moves.filter((m) => m.id !== move.id || (m.kind === 'attach') !== (move.kind === 'attach'));
  return [others, [...others, move]].find((shorter) => outcome(index, shorter) === result) ?? all;
}

/** Leaves out the moves that change nothing any more, for example because they have been saved. */
export function tidy(index: BadgerIndex, moves: Move[]): Move[] {
  const result = outcome(index, moves);
  return moves.reduce((left, move) => {
    const without = left.filter((m) => m !== move);
    return outcome(index, without) === result ? without : left;
  }, moves);
}

/** An entry moved twice is one change; each beat an entry is put on is one of its own. */
export const countChanges = (moves: Move[]): number => new Set(moves.map((m) => (m.kind === 'attach' ? `${m.id}@${m.beat}` : m.id))).size;

export interface Marks {
  beats: ReadonlySet<string>;
  /** `looseKey` of each list a loose entry was put in. */
  loose: ReadonlySet<string>;
  /** beat id -> ids of the entries put on it */
  attached: ReadonlyMap<string, string[]>;
}

export function marksOf(moves: Move[]): Marks {
  const beats = new Set<string>();
  const loose = new Set<string>();
  const attached = new Map<string, string[]>();
  for (const m of moves) {
    if (m.kind === 'beat') beats.add(m.id);
    else if (m.kind === 'loose') loose.add(looseKey(m.to.act, m.id));
    else attached.set(m.beat, [...(attached.get(m.beat) ?? []).filter((x) => x !== m.id), m.id]);
  }
  return { beats, loose, attached };
}
