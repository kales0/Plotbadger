// The outline as data: acts → beats → moments in telling order, and the edits that keep `order`,
// `act` and `parent` consistent when a beat is moved or added. No React in here.

import type { Act, Beat, Entity } from '../../../shared/types.ts';
import { orderedBeats } from '../../../shared/access.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { asNumber, asString } from '../../lib/util.ts';

export interface BeatNode { beat: Beat; children: BeatNode[] }
/** act = null holds the beats that are not in any act. */
export interface OutlineSection { act: Act | null; beats: BeatNode[] }

/** A place in the outline. With neither `after` nor `before` it means the end of that list. */
export interface Spot { act: string | null; parent: string | null; after?: string; before?: string }

export type Patches = Map<string, Record<string, unknown>>;
export type BeatKind = 'beat' | 'gap';

export const spotKey = (s: Spot): string => [s.act ?? '', s.parent ?? '', s.after ?? '', s.before ?? ''].join('|');

// ───────────────────────── reading ─────────────────────────

/** Position of every beat (cut ones and other branches included) in the order the story is told. */
export function tellingRank(index: BadgerIndex): Map<string, number> {
  // orderedBeats leaves cut beats out; the outline can show them, so they are ranked as if they were live.
  const beats = index.byType.beats.map((b) => (b.status === 'cut' ? { ...b, status: undefined } : b));
  const all = orderedBeats({ ...index, byType: { ...index.byType, beats } }, null);
  return new Map(all.map((b, i) => [b.id, i]));
}

/** The beat this one is a moment of. Ignores links to nothing, to other kinds of entry, and loops. */
export function parentOf(beat: Entity, index: BadgerIndex): Beat | undefined {
  const up = (e: Entity): Beat | undefined => {
    const p = index.byId.get(asString(e.parent));
    return p?.type === 'beats' ? (p as Beat) : undefined;
  };
  const parent = up(beat);
  const seen = new Set<string>();
  for (let cur = parent; cur && !seen.has(cur.id); cur = up(cur)) {
    if (cur.id === beat.id) return undefined;
    seen.add(cur.id);
  }
  return parent;
}

/** The act a beat is told in: its own, or that of the beat it belongs to. */
export function actOf(beat: Entity, index: BadgerIndex): string | null {
  for (let cur: Entity | undefined = beat; cur; cur = parentOf(cur, index)) {
    const id = asString(cur.act);
    if (id) return index.byId.get(id)?.type === 'acts' ? id : null;
  }
  return null;
}

export function sortedActs(index: BadgerIndex): Act[] {
  return [...(index.byType.acts as Act[])].sort((a, b) => (asNumber(a.order) ?? 1e9) - (asNumber(b.order) ?? 1e9) || a.name.localeCompare(b.name));
}

/** `loose`: entries placed in an act without a beat. A hidden act still appears when it holds something that does not. */
export function buildOutline(index: BadgerIndex, branch: string | null, showCut: boolean, rank: Map<string, number>, loose?: ReadonlyMap<string, Entity[]>): OutlineSection[] {
  const shown = (e: Entity) => inBranch(e, branch, index) && (showCut || e.status !== 'cut');
  const beats = (index.byType.beats as Beat[]).filter(shown).sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
  const visible = new Set(beats.map((b) => b.id));

  const children = new Map<string, Beat[]>();
  const top = new Map<string, Beat[]>();
  const push = (map: Map<string, Beat[]>, key: string, b: Beat) => { const list = map.get(key); if (list) list.push(b); else map.set(key, [b]); };
  for (const b of beats) {
    // A moment whose beat is hidden (cut, or in another branch) moves up to the nearest visible level.
    let p = parentOf(b, index);
    while (p && !visible.has(p.id)) p = parentOf(p, index);
    if (p) push(children, p.id, b);
    else push(top, actOf(b, index) ?? '', b);
  }
  const node = (beat: Beat): BeatNode => ({ beat, children: (children.get(beat.id) ?? []).map(node) });

  const sections: OutlineSection[] = sortedActs(index)
    .filter((a) => shown(a) || top.has(a.id) || loose?.get(a.id)?.some(shown))
    .map((act) => ({ act, beats: (top.get(act.id) ?? []).map(node) }));
  if (top.has('')) sections.push({ act: null, beats: (top.get('') ?? []).map(node) });
  return sections;
}

export function flatten(nodes: BeatNode[]): BeatNode[] {
  return nodes.flatMap((n) => [n, ...flatten(n.children)]);
}

/** Keep matching beats and the beats that contain them. `keepAct` keeps an act for something other than its beats. */
export function pruneSections(sections: OutlineSection[], keep: (b: Beat) => boolean, keepAct: (act: string) => boolean): OutlineSection[] {
  const prune = (nodes: BeatNode[]): BeatNode[] => nodes.flatMap((n) => {
    const children = prune(n.children);
    return children.length || keep(n.beat) ? [{ beat: n.beat, children }] : [];
  });
  return sections.map((s) => ({ act: s.act, beats: prune(s.beats) })).filter((s) => s.beats.length > 0 || (!!s.act && keepAct(s.act.id)));
}

/** Where a beat sits in the visible outline. */
export interface Location { section: number; siblings: BeatNode[]; at: number; parent: BeatNode | null; grandparent: BeatNode | null }

export function locate(sections: OutlineSection[], id: string): Location | undefined {
  const walk = (nodes: BeatNode[], section: number, parent: BeatNode | null, grandparent: BeatNode | null): Location | undefined => {
    for (let at = 0; at < nodes.length; at++) {
      if (nodes[at].beat.id === id) return { section, siblings: nodes, at, parent, grandparent };
      const found = walk(nodes[at].children, section, nodes[at], parent);
      if (found) return found;
    }
    return undefined;
  };
  for (let i = 0; i < sections.length; i++) {
    const found = walk(sections[i].beats, i, null, null);
    if (found) return found;
  }
  return undefined;
}

// ───────────────────────── pacing ─────────────────────────

export function intensityOf(beat: Entity): number | undefined {
  const n = asNumber(beat.intensity);
  return n === undefined || n < 0.5 ? undefined : Math.min(5, Math.round(n));
}

/** A beat's own estimate, or the sum of its moments when it has none. */
export function minutesOf(node: BeatNode): number | undefined {
  const own = asNumber(node.beat.minutes);
  if (own !== undefined && own > 0) return own;
  return sumMinutes(node.children);
}

export function sumMinutes(nodes: BeatNode[]): number | undefined {
  const known = nodes.map(minutesOf).filter((m): m is number => m !== undefined);
  return known.length ? known.reduce((a, b) => a + b, 0) : undefined;
}

export function formatMinutes(total: number): string {
  const n = Math.round(total);
  if (n < 60) return `${n} min`;
  const rest = n % 60;
  return rest ? `${Math.floor(n / 60)} h ${rest} min` : `${n / 60} h`;
}

// ───────────────────────── editing ─────────────────────────

/** Everything in one list, hidden beats included, so renumbering never collides with something out of view. */
function siblingsAt(index: BadgerIndex, rank: Map<string, number>, spot: Spot, without?: string): Beat[] {
  return (index.byType.beats as Beat[])
    .filter((b) => {
      if (b.id === without) return false;
      const parent = parentOf(b, index)?.id ?? null;
      return parent === spot.parent && (parent !== null || actOf(b, index) === spot.act);
    })
    .sort((a, b) => (rank.get(a.id) ?? 0) - (rank.get(b.id) ?? 0));
}

function insertAt(siblings: Beat[], spot: Spot, rank: Map<string, number>): number {
  const after = spot.after === undefined ? undefined : rank.get(spot.after);
  const before = spot.before === undefined ? undefined : rank.get(spot.before);
  if (after === undefined && before === undefined) return siblings.length;
  // Compared by rank rather than identity: the neighbour on screen may really live one level down.
  const at = siblings.findIndex((s) => { const r = rank.get(s.id) ?? 0; return after !== undefined ? r > after : r >= before!; });
  return at < 0 ? siblings.length : at;
}

function descendants(id: string, index: BadgerIndex): Beat[] {
  const out: Beat[] = [];
  const ids = new Set([id]);
  for (let grew = true; grew;) {
    grew = false;
    for (const b of index.byType.beats as Beat[]) {
      const p = parentOf(b, index);
      if (p && ids.has(p.id) && !ids.has(b.id)) { ids.add(b.id); out.push(b); grew = true; }
    }
  }
  return out;
}

const actAt = (spot: Spot, index: BadgerIndex): string | null => {
  const parent = spot.parent ? index.byId.get(spot.parent) : undefined;
  return parent ? actOf(parent, index) : spot.act;
};

/** The field changes that put a beat at `spot`. Empty when it is already there or cannot go there. */
export function planMove(index: BadgerIndex, rank: Map<string, number>, id: string, spot: Spot): Patches {
  const patches: Patches = new Map();
  const beat = index.byId.get(id);
  if (!beat || beat.type !== 'beats') return patches;
  const below = descendants(id, index);
  if (spot.parent === id || below.some((b) => b.id === spot.parent)) return patches;
  const add = (key: string, patch: Record<string, unknown>) => patches.set(key, { ...patches.get(key), ...patch });

  const list: Entity[] = siblingsAt(index, rank, spot, id);
  list.splice(insertAt(list as Beat[], spot, rank), 0, beat);
  list.forEach((b, i) => { if (b.order !== i + 1) add(b.id, { order: i + 1 }); });

  const act = actAt(spot, index);
  if ((asString(beat.parent) || null) !== spot.parent) add(id, { parent: spot.parent });
  if ((asString(beat.act) || null) !== act) add(id, { act });
  // Moments that name an act of their own would otherwise be told in the act their beat has left.
  if (actOf(beat, index) !== act) for (const b of below) if (asString(b.act) && b.act !== act) add(b.id, { act });
  return patches;
}

/** Fields for a new beat at `spot`, plus the renumbering that makes room for it. */
export function planInsert(index: BadgerIndex, rank: Map<string, number>, spot: Spot): { fields: Partial<Beat>; shift: Patches } {
  const list = siblingsAt(index, rank, spot);
  const at = insertAt(list, spot, rank);
  const shift: Patches = new Map();
  list.forEach((b, i) => { const order = i < at ? i + 1 : i + 2; if (b.order !== order) shift.set(b.id, { order }); });
  const act = actAt(spot, index);
  return { fields: { order: at + 1, ...(act ? { act } : {}), ...(spot.parent ? { parent: spot.parent } : {}) }, shift };
}

/** Swap an act with its visible neighbour and renumber all acts. */
export function planActMove(index: BadgerIndex, visible: string[], id: string, dir: -1 | 1): Patches {
  const patches: Patches = new Map();
  const other = visible[visible.indexOf(id) + dir];
  const acts = sortedActs(index);
  const moving = acts.find((a) => a.id === id);
  if (!other || !moving) return patches;
  const list = acts.filter((a) => a.id !== id);
  list.splice(list.findIndex((a) => a.id === other) + (dir > 0 ? 1 : 0), 0, moving);
  list.forEach((a, i) => { if (a.order !== i + 1) patches.set(a.id, { order: i + 1 }); });
  return patches;
}

/** Patches that restore the present values of whatever `patches` is about to change. */
export function inverse(patches: Patches, index: BadgerIndex): Patches {
  const back: Patches = new Map();
  for (const [id, patch] of patches) {
    const e = index.byId.get(id);
    if (e) back.set(id, Object.fromEntries(Object.keys(patch).map((k) => [k, e[k] ?? null])));
  }
  return back;
}
