// What the Map view knows about each place: nesting, contents, and the beats it is part of.

import type { BadgerIndex } from '../../../shared/graph.ts';
import type { PlayBeat, Playthrough } from '../../../shared/playthrough.ts';
import type { Beat, Entity } from '../../../shared/types.ts';
import { asRows, asString, asStrings, plural } from '../../lib/util.ts';
import { byPlayOrder } from '../../story/cinematics.ts';

export interface PlaceTree {
  roots: string[];
  kids: Map<string, string[]>;
  parent: Map<string, string>;
}

/** Nesting of the given places. A parent that is missing, hidden or part of a loop counts as none. */
export function buildTree(places: Entity[], compare: (a: Entity, b: Entity) => number): PlaceTree {
  const byId = new Map(places.map((p) => [p.id, p]));
  const parent = new Map<string, string>();
  for (const p of places) {
    const up = asString(p.parent);
    if (!byId.has(up) || up === p.id) continue;
    // Walk the links accepted so far; joining this one must not close a loop.
    let cur: string | undefined = up;
    while (cur && cur !== p.id) cur = parent.get(cur);
    if (cur !== p.id) parent.set(p.id, up);
  }
  const kids = new Map<string, string[]>();
  const roots: string[] = [];
  for (const p of [...places].sort(compare)) {
    const up = parent.get(p.id);
    if (!up) roots.push(p.id);
    else kids.set(up, [...(kids.get(up) ?? []), p.id]);
  }
  return { roots, kids, parent };
}

/** Top to bottom, with depth. */
export function flatten(tree: PlaceTree): { id: string; depth: number }[] {
  const out: { id: string; depth: number }[] = [];
  const walk = (ids: string[], depth: number) => { for (const id of ids) { out.push({ id, depth }); walk(tree.kids.get(id) ?? [], depth + 1); } };
  walk(tree.roots, 0);
  return out;
}

/** A place and everything nested in it. */
export function inside(tree: PlaceTree, id: string): string[] {
  const out = [id];
  for (let i = 0; i < out.length; i++) out.push(...(tree.kids.get(out[i]) ?? []));
  return out;
}

export interface Contents {
  items: string[]; clues: string[]; people: string[]; dialogues: string[]; puzzles: string[];
  /** Computers and other things to use that stand here. */
  interactables: string[];
  /** In the order they play. */
  cinematics: string[];
  /** In telling order. */
  beats: string[];
  hotspots: number;
}
const nothing = (): Contents => ({ items: [], clues: [], people: [], dialogues: [], puzzles: [], interactables: [], cinematics: [], beats: [], hotspots: 0 });
export const NOTHING: Contents = nothing();

const ROLE_ORDER = ['key', 'optional', '', 'flavor'];

export function contentsOf(index: BadgerIndex, play: Playthrough, places: Entity[], visible: (e: Entity) => boolean): Map<string, Contents> {
  const map = new Map(places.map((p) => [p.id, nothing()]));
  const live = (list: Entity[]) => list.filter((e) => e.status !== 'cut' && visible(e));
  const put = (place: unknown, key: Exclude<keyof Contents, 'hotspots'>, id: string) => { const list = map.get(asString(place))?.[key]; if (list && !list.includes(id)) list.push(id); };
  const rank = (e: Entity) => { const i = ROLE_ORDER.indexOf(asString(e.role)); return i < 0 ? 2 : i; };
  for (const e of live(index.byType.items).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))) put(e.location, 'items', e.id);
  for (const e of live(index.byType.interactables)) put(e.location, 'interactables', e.id);
  for (const e of live(index.byType.clues)) put(e.foundAt, 'clues', e.id);
  for (const e of live(index.byType.dialogues)) put(e.location, 'dialogues', e.id);
  for (const e of live(index.byType.puzzles)) put(e.location, 'puzzles', e.id);
  for (const e of live(index.byType.cinematics).sort(byPlayOrder)) put(e.location, 'cinematics', e.id);
  for (const s of play.beats) for (const id of asStrings(s.beat.locations)) put(id, 'beats', s.beat.id);
  for (const p of places) {
    for (const id of asStrings(p.residents)) if (index.byId.get(id)?.type === 'characters') put(p.id, 'people', id);
    map.get(p.id)!.hotspots = asRows(p.hotspots).length;
  }
  for (const e of live(index.byType.characters)) put(e.home, 'people', e.id);
  return map;
}

/**
 * What a place has to do with a beat: the beat takes place there ("here"), the place is inside one of the beat's places
 * ("inside"), it is one of those and still locked when the beat ends ("locked"), or it is not part of the beat ("no").
 * While no beat has a place, every place counts as reachable everywhere and no place is part of a beat.
 */
export type PlaceState = 'here' | 'inside' | 'locked' | 'no';
export function placeState(id: string, step: PlayBeat, tracked: boolean): PlaceState {
  if (!tracked) return 'no';
  if (step.lockedPlaces.some((l) => l.id === id)) return 'locked';
  return step.places.includes(id) ? 'here' : step.openLocations.includes(id) ? 'inside' : 'no';
}

/** The beats a place is part of, in telling order. A moment that only uses the places of its beat is not counted again. */
export function beatsWith(id: string, play: Playthrough): Beat[] {
  return play.beats.filter((s) => !s.placesFrom && placeState(id, s, play.tracked) !== 'no').map((s) => s.beat);
}

export type Reach = 'in' | 'locked' | 'none';
export const REACHES: Reach[] = ['in', 'locked', 'none'];
/** Part of a beat where the player can go to it, part of beats where it is always locked, or part of no beat. */
export function reachOf(id: string, play: Playthrough): Reach {
  const states = play.beats.map((s) => placeState(id, s, play.tracked));
  return states.some((x) => x === 'here' || x === 'inside') ? 'in' : states.includes('locked') ? 'locked' : 'none';
}

/** "In 2 beats: Beat A, Beat C" */
export function reachText(id: string, play: Playthrough): string {
  const names = beatsWith(id, play).map((b) => asString(b.name) || b.id);
  if (!names.length) return 'Unassigned';
  const shown = names.length > 4 ? `${names.slice(0, 3).join(', ')} and ${names.length - 3} more` : names.join(', ');
  return `In ${plural(names.length, 'beat')}: ${shown}`;
}

// ───────────────────────── ways between places ─────────────────────────

export interface Way { from: string; to: string; via: string }
/** The two directions between a pair of places, drawn as one line. */
export interface WayPair { key: string; a: string; b: string; ways: Way[] }

export const pairKey = (x: string, y: string): string => [x, y].sort().join('|');

export function waysOf(places: Entity[]): WayPair[] {
  const known = new Set(places.map((p) => p.id));
  const pairs = new Map<string, WayPair>();
  for (const p of places) for (const c of asRows(p.connections)) {
    const to = asString(c.to);
    if (!known.has(to) || to === p.id) continue;
    const key = pairKey(p.id, to);
    let pair = pairs.get(key);
    if (!pair) pairs.set(key, (pair = { key, a: p.id, b: to, ways: [] }));
    pair.ways.push({ from: p.id, to, via: asString(c.via).trim() });
  }
  return [...pairs.values()];
}
