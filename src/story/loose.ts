// Entries that are in an act without being one of its beats, and entries that are nowhere in the story yet.
// Pure; the lists are worked out once per index.

import type { CollectionKey, Entity } from '../../shared/types.ts';
import { locationAccess } from '../../shared/access.ts';
import type { BadgerIndex } from '../../shared/graph.ts';
import { asString, asStrings } from '../lib/util.ts';
import { beatsInvolving } from './appearances.ts';

/**
 * The pieces of story that want a place in it: things that happen or play out. The Unassigned section lists
 * these, in this order, when they are in no act and on no beat. Cast, places, items, clues and lore are not
 * listed there: they are what the story is told with, and most of them never sit on one beat. Ideas are not
 * listed either: an idea is a note that has not been worked into the story yet, and many are about how the game
 * is made and never become part of it.
 */
export const STORY_KINDS: CollectionKey[] = ['cases', 'puzzles', 'dialogues', 'cinematics', 'scripts'];

/** Acts themselves, beats (which have their one `act`) and branches are never loose in an act. */
export const canBeLoose = (e: Entity): boolean => e.type !== 'acts' && e.type !== 'beats' && e.type !== 'branches';

/** The acts an entry is placed in directly. Ids of acts that do not exist are left out. */
export function actsOf(e: Entity, index: BadgerIndex): string[] {
  return canBeLoose(e) ? [...new Set(asStrings(e.acts))].filter((id) => index.byId.get(id)?.type === 'acts') : [];
}

const byName = (a: Entity, b: Entity): number => asString(a.name).localeCompare(asString(b.name), undefined, { numeric: true }) || a.id.localeCompare(b.id);

/** Act id -> the entries placed in it: first those in the act's own order, then the others by name. */
export function placedByAct(index: BadgerIndex): Map<string, Entity[]> {
  const map = new Map<string, Entity[]>();
  for (const e of index.byId.values()) {
    for (const act of actsOf(e, index)) {
      const list = map.get(act);
      if (list) list.push(e);
      else map.set(act, [e]);
    }
  }
  for (const [act, list] of map) {
    const at = new Map(asStrings(index.byId.get(act)?.looseOrder).map((id, i) => [id, i]));
    list.sort((a, b) => (at.get(a.id) ?? 1e9) - (at.get(b.id) ?? 1e9) || byName(a, b));
  }
  return map;
}

/** Ids of the beats an entry is tied to by a field, its own or the beat's. Words in a text do not count. */
export function beatsHolding(id: string, index: BadgerIndex): string[] {
  const found = new Set<string>();
  for (const e of index.in.get(id) ?? []) if (e.via === 'field' && index.byId.get(e.from)?.type === 'beats') found.add(e.from);
  for (const e of index.out.get(id) ?? []) if (e.via === 'field' && index.byId.get(e.to)?.type === 'beats') found.add(e.to);
  return [...found];
}

/** The other way round: ids of the entries a beat is tied to by a field. Acts, beats and branches are left out. */
export function heldBy(beat: string, index: BadgerIndex): string[] {
  const found = new Set<string>();
  const take = (id: string) => { const e = index.byId.get(id); if (e && canBeLoose(e)) found.add(id); };
  for (const e of index.out.get(beat) ?? []) if (e.via === 'field') take(e.to);
  for (const e of index.in.get(beat) ?? []) if (e.via === 'field') take(e.from);
  return [...found];
}

const NO_PLACES: ReadonlyMap<string, string> = new Map();
const firstBeats = new WeakMap<BadgerIndex, Map<string, ReadonlyMap<string, string>>>();

/** Place id -> the first beat in telling order that is set there, or at a place this one is inside of. */
function firstBeatAt(index: BadgerIndex, branch: string | null): ReadonlyMap<string, string> {
  let byBranch = firstBeats.get(index);
  if (!byBranch) firstBeats.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  let first = byBranch.get(key);
  if (!first) {
    const access = locationAccess(index, branch);
    // While no beat has a place, every place counts as open in every beat, which says nothing about where one is entered.
    byBranch.set(key, (first = access.tracked ? access.firstOpen : NO_PLACES));
  }
  return first;
}

/**
 * The beat of a cinematic that plays the first time the player enters a place: the first beat in telling order that
 * is set at that place, and no other beat. Undefined for any other cinematic, for one that names a beat of its own,
 * and while no beat is set at the place. The rule lives in this file because it has to load without the browser;
 * story/cinematics.ts hands it on.
 */
export function enteringBeat(e: Entity, index: BadgerIndex, branch: string | null = null): string | undefined {
  if (e.type !== 'cinematics' || e.trigger !== 'first-enter') return undefined;
  const named = index.byId.get(asString(e.beat));
  if (named?.type === 'beats' && named.status !== 'cut') return undefined;
  return firstBeatAt(index, branch).get(asString(e.location));
}

/** A moment is in the act of the beat it is part of. */
function actOfBeat(id: string, index: BadgerIndex): string {
  let beat = index.byId.get(id);
  for (let i = 0; beat && i < 20; i++) {
    if (asString(beat.act)) return asString(beat.act);
    beat = index.byId.get(asString(beat.parent));
  }
  return '';
}

/** An entry that is on a beat of the act is shown on that beat, not beside the act's beats. */
function onBeatOf(e: Entity, act: string, index: BadgerIndex, branch: string | null): boolean {
  const entering = enteringBeat(e, index, branch);
  return beatsHolding(e.id, index).some((b) => actOfBeat(b, index) === act) || (!!entering && actOfBeat(entering, index) === act);
}

export interface Loose {
  /** Act id -> the entries placed in it that are on none of its beats. */
  byAct: ReadonlyMap<string, Entity[]>;
  /** Story material in no act and in no beat, by kind and then by name. */
  nowhere: Entity[];
}

const cache = new WeakMap<BadgerIndex, Map<string, Loose>>();

/**
 * Cut entries and those of other branches are included; the views leave out what they do not show.
 * `branch`: the story as told in that branch decides which beat a cinematic is first met in. Without it, every branch counts.
 */
export function looseEntries(index: BadgerIndex, branch: string | null = null): Loose {
  let byBranch = cache.get(index);
  if (!byBranch) cache.set(index, (byBranch = new Map()));
  const key = branch ?? '';
  let loose = byBranch.get(key);
  if (!loose) {
    const nowhere = STORY_KINDS.flatMap((kind) => (index.byType[kind] ?? [])
      .filter((e) => actsOf(e, index).length === 0 && beatsInvolving(e.id, index).length === 0 && !enteringBeat(e, index, branch))
      .sort(byName));
    const byAct = new Map([...placedByAct(index)].map(([act, list]) => [act, list.filter((e) => !onBeatOf(e, act, index, branch))] as const).filter(([, list]) => list.length > 0));
    byBranch.set(key, (loose = { byAct, nowhere }));
  }
  return loose;
}
