// What the Map view knows about each place: nesting, contents, and when the player can get there.

import type { BadgerIndex } from '../../../shared/graph.ts';
import type { Playthrough } from '../../../shared/playthrough.ts';
import type { Beat, Entity } from '../../../shared/types.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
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
  /** In the order they play. */
  cinematics: string[];
  /** In telling order. */
  beats: string[];
  hotspots: number;
}
const nothing = (): Contents => ({ items: [], clues: [], people: [], dialogues: [], puzzles: [], cinematics: [], beats: [], hotspots: 0 });
export const NOTHING: Contents = nothing();

const ROLE_ORDER = ['key', 'optional', '', 'flavor'];

export function contentsOf(index: BadgerIndex, play: Playthrough, places: Entity[], visible: (e: Entity) => boolean): Map<string, Contents> {
  const map = new Map(places.map((p) => [p.id, nothing()]));
  const live = (list: Entity[]) => list.filter((e) => e.status !== 'cut' && visible(e));
  const put = (place: unknown, key: Exclude<keyof Contents, 'hotspots'>, id: string) => { const list = map.get(asString(place))?.[key]; if (list && !list.includes(id)) list.push(id); };
  const rank = (e: Entity) => { const i = ROLE_ORDER.indexOf(asString(e.role)); return i < 0 ? 2 : i; };
  for (const e of live(index.byType.items).sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name))) put(e.location, 'items', e.id);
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

/** A stretch of the story during which a place is open. `from` undefined = from the start; `to` = the beat that closes it. */
export interface Stretch { from?: Beat; to?: Beat }

export function stretches(id: string, play: Playthrough): Stretch[] {
  const out: Stretch[] = [];
  let cur: Stretch | undefined;
  for (const s of play.beats) {
    const open = s.openLocations.includes(id);
    if (open && !cur) out.push((cur = s.newlyOpen.includes(id) ? { from: s.beat } : {}));
    else if (!open && cur) { cur.to = s.beat; cur = undefined; }
  }
  return out;
}

export type Reach = 'start' | 'later' | 'never' | 'unset';
export function reachOf(id: string, play: Playthrough): Reach {
  if (!play.tracked) return 'unset';
  const first = play.beats.findIndex((s) => s.openLocations.includes(id));
  return first < 0 ? 'never' : play.beats[first].newlyOpen.includes(id) ? 'later' : 'start';
}

/** "Open from the start until X; again from Y" */
export function reachText(id: string, play: Playthrough): string {
  if (!play.tracked) return 'Not opened or closed anywhere yet';
  const list = stretches(id, play);
  if (!list.length) return 'Never opens';
  const text = list.map((s) => `${s.from ? `from ${asString(s.from.name)}` : 'from the start'}${s.to ? ` until ${asString(s.to.name)}` : ''}`).join('; again ');
  return `Open ${text}`;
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
