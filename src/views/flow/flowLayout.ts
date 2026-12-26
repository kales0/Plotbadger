// Where every beat and act band goes. All numbers are rem.
//
// A beat's saved `pos` is its "raw" position. Bands never overlap: when an act grows into the next
// one, the later acts are drawn shifted to the right, without touching what is saved. So:
//   drawn position = raw position + shift of the act
// An act where no beat has been placed by hand is arranged automatically, start to end.

import { layoutGraph } from '../../canvas/index.ts';
import type { Point } from '../../canvas/index.ts';

export interface BeatBox { id: string; act: string; order?: number; pos?: Point; w: number; h: number }
export interface FlowLink { source: string; target: string }

/** The end of a line that leads to a beat on another level. */
export interface Stub { id: string; from: string; to: string; x: number; y: number; w: number; h: number }

export interface Band {
  act: string;                       // act id, '' = beats without an act
  left: number; right: number;       // the drawn band
  inLeft: number; inRight: number;   // the part that is needed for its beats
  shift: number;
  placed: boolean;                   // false = arranged automatically
  count: number;
}

export interface FlowLayout { at: Map<string, Point>; bands: Band[]; top: number; bottom: number }

const PAD_X = 2;
const PAD_Y = 2;
const BAND_GAP = 1;
const MIN_BAND = 18;
const MIN_HEIGHT = 16;
export const RANK_GAP = 6;
export const NODE_GAP = 2;

interface Rect { x: number; y: number; w: number; h: number }
const hits = (a: Rect, b: Rect, gap: number): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** Move a card down until it is clear of everything already there. */
export function settle(r: Rect, taken: Rect[]): Rect {
  let cur = r;
  for (let guard = 0; guard <= taken.length; guard++) {
    const block = taken.find((t) => hits(cur, t, NODE_GAP * 0.75));
    if (!block) break;
    cur = { ...cur, y: block.y + block.h + NODE_GAP };
  }
  return cur;
}

const byPlace = (a: BeatBox, b: BeatBox): number => (a.order ?? Infinity) - (b.order ?? Infinity) || (a.id < b.id ? -1 : 1);

/** Rows of loose beats (no lines, no order) under everything else. */
function shelf(items: BeatBox[], taken: Rect[], out: Map<string, Point>): void {
  if (!items.length) return;
  const left = taken.length ? Math.min(...taken.map((t) => t.x)) : 0;
  const right = Math.max(left + 52, ...taken.map((t) => t.x + t.w));
  let x = left;
  let y = taken.length ? Math.max(...taken.map((t) => t.y + t.h)) + NODE_GAP : 0;
  let row = 0;
  for (const b of items) {
    if (x > left && x + b.w > right) { x = left; y += row + NODE_GAP; row = 0; }
    out.set(b.id, { x, y });
    taken.push({ x, y, w: b.w, h: b.h });
    x += b.w + NODE_GAP;
    row = Math.max(row, b.h);
  }
}

/** Arrange one act from scratch, starting at x = 0. */
function arrange(members: BeatBox[], links: FlowLink[]): Map<string, Point> {
  const sorted = [...members].sort(byPlace);
  const linked = new Set(links.flatMap((l) => [l.source, l.target]));
  const numbered = sorted.filter((b) => b.order !== undefined);
  const edges = [...links];
  // A beat without lines still reads in story order when it has one.
  numbered.forEach((b, i) => {
    if (linked.has(b.id)) return;
    if (i > 0) edges.push({ source: numbered[i - 1].id, target: b.id });
    else if (numbered.length > 1) edges.push({ source: b.id, target: numbered[1].id });
  });
  const main = sorted.filter((b) => linked.has(b.id) || b.order !== undefined);
  const out = main.length
    ? layoutGraph(main.map((b) => ({ id: b.id, width: b.w, height: b.h })), edges, { direction: 'LR', nodeGap: NODE_GAP, rankGap: RANK_GAP })
    : new Map<string, Point>();
  shelf(sorted.filter((b) => !out.has(b.id)), main.map((b) => ({ ...out.get(b.id)!, w: b.w, h: b.h })), out);
  const minX = Math.min(...members.map((b) => out.get(b.id)!.x));
  for (const [id, p] of out) out.set(id, { x: p.x - minX, y: p.y });
  return out;
}

/** Fit beats that have no position yet in between the ones that do. */
function fitIn(members: BeatBox[], links: FlowLink[]): Map<string, Point> {
  const out = new Map<string, Point>();
  const size = new Map(members.map((b) => [b.id, b]));
  const taken: Rect[] = [];
  for (const b of members) if (b.pos) { out.set(b.id, b.pos); taken.push({ ...b.pos, w: b.w, h: b.h }); }
  let waiting = members.filter((b) => !b.pos).sort(byPlace);
  for (let progress = true; progress && waiting.length;) {
    progress = false;
    for (const b of waiting) {
      const before = links.find((l) => l.target === b.id && out.has(l.source));
      const after = before ? undefined : links.find((l) => l.source === b.id && out.has(l.target));
      const near = before ? size.get(before.source)! : after ? size.get(after.target)! : undefined;
      if (!near) continue;
      const p = out.get(near.id)!;
      const spot = settle({ x: before ? p.x + near.w + RANK_GAP : p.x - RANK_GAP - b.w, y: p.y + near.h / 2 - b.h / 2, w: b.w, h: b.h }, taken);
      out.set(b.id, { x: spot.x, y: spot.y });
      taken.push(spot);
      progress = true;
    }
    waiting = waiting.filter((b) => !out.has(b.id));
  }
  shelf(waiting, taken, out);
  return out;
}

/** `acts` in story order. Beats whose act is '' go into a last band. */
export function layoutFlow(boxes: BeatBox[], links: FlowLink[], acts: string[], fresh = false): FlowLayout {
  const list = fresh ? boxes.map((b) => ({ ...b, pos: undefined })) : boxes;
  const groups = new Map<string, BeatBox[]>(acts.map((a) => [a, []]));
  for (const b of list) {
    const key = groups.has(b.act) ? b.act : '';
    const group = groups.get(key);
    if (group) group.push(b); else groups.set(key, [b]);
  }
  const at = new Map<string, Point>();
  const bands: Band[] = [];
  let cursor: number | undefined;
  let middle = 0;

  for (const [act, members] of groups) {
    const placed = members.some((b) => b.pos);
    const ids = new Set(members.map((b) => b.id));
    const inner = links.filter((l) => ids.has(l.source) && ids.has(l.target));
    let shift = 0;
    let inLeft = cursor ?? 0;
    if (members.length) {
      const own = placed ? fitIn(members, inner) : arrange(members, inner);
      let dy = 0;
      if (placed) {
        const rawLeft = Math.min(...members.map((b) => own.get(b.id)!.x)) - PAD_X;
        shift = cursor === undefined ? 0 : Math.max(0, cursor - rawLeft);
        inLeft = rawLeft + shift;
      } else {
        // Keep the thread level where it crosses from an earlier act into this one.
        const bridge = links.find((l) => ids.has(l.target) && at.has(l.source));
        const from = bridge && list.find((b) => b.id === bridge.source);
        const into = bridge && members.find((b) => b.id === bridge.target);
        if (from && into) dy = at.get(from.id)!.y + from.h / 2 - (own.get(into.id)!.y + into.h / 2);
        else {
          const ys = members.flatMap((b) => [own.get(b.id)!.y, own.get(b.id)!.y + b.h]);
          dy = middle - (Math.min(...ys) + Math.max(...ys)) / 2;
        }
      }
      const dx = placed ? shift : inLeft + PAD_X;
      for (const b of members) { const p = own.get(b.id)!; at.set(b.id, { x: p.x + dx, y: p.y + dy }); }
      const ys = members.flatMap((b) => [at.get(b.id)!.y, at.get(b.id)!.y + b.h]);
      middle = (Math.min(...ys) + Math.max(...ys)) / 2;
    }
    const inRight = Math.max(inLeft + MIN_BAND, ...members.map((b) => at.get(b.id)!.x + b.w + PAD_X));
    bands.push({ act, left: inLeft, right: inRight, inLeft, inRight, shift, placed, count: members.length });
    cursor = inRight + BAND_GAP;
  }
  // Neighbouring bands always meet, so there is no dead space between acts.
  for (let i = 0; i + 1 < bands.length; i++) bands[i].right = bands[i + 1].left - BAND_GAP;

  const rects = list.map((b) => ({ ...at.get(b.id)!, h: b.h }));
  let top = rects.length ? Math.min(...rects.map((r) => r.y)) - PAD_Y : -MIN_HEIGHT / 2;
  let bottom = rects.length ? Math.max(...rects.map((r) => r.y + r.h)) + PAD_Y : MIN_HEIGHT / 2;
  const missing = MIN_HEIGHT - (bottom - top);
  if (missing > 0) { top -= missing / 2; bottom += missing / 2; }
  return { at, bands, top, bottom };
}

/** The band under an x position. A beat pushed just past its own act stays in it. */
export function bandAt(layout: FlowLayout, x: number, current?: string): Band | undefined {
  const { bands } = layout;
  const i = bands.findIndex((b) => x < b.right + BAND_GAP / 2);
  const hit = bands[i < 0 ? bands.length - 1 : i];
  if (!hit || current === undefined || hit.act === current) return hit;
  const own = bands[bands.indexOf(hit) + 1];
  return own?.act === current && x > hit.inRight ? own : hit;
}

export const shiftOf = (layout: FlowLayout, act: string): number => layout.bands.find((b) => b.act === act)?.shift ?? 0;
