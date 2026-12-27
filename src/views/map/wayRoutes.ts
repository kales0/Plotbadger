// Paths for the lines between places: they run in the space between the cards, never behind one where there
// is a way round, and the words on each line sit where nothing else is. Pure geometry, in rem.

import type { Box } from './mapLayout.ts';

export interface Rect { x: number; y: number; w: number; h: number }
type Point = [x: number, y: number];
export interface WayRoute { points: Point[]; label: { x: number; y: number } }

/** How far a line runs straight out of a card before it may turn. Less than half the gap between cards. */
const STUB = 0.75;
/** Lines keep at least this far from cards they pass. */
const CLEAR = 0.4;
/** Distances from a card at which lines may run beside it. */
const LANES = [1, 0.5];
/** The part of a box with its picture, name and counts; lines and words stay off it. */
const HEAD = 7.25;
const COST = { bend: 4, port: 1, busyPort: 5, along: 3, sideWall: 4 };
const LIMIT = 60_000;

const DIRS: Point[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // right, down, left, up
const back = (d: number): number => (d + 2) % 4;
const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.01;

const overlap = (a: Rect, b: Rect): number => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
const spanOf = ([ax, ay]: Point, [bx, by]: Point): Rect => ({ x: Math.min(ax, bx), y: Math.min(ay, by), w: Math.abs(ax - bx), h: Math.abs(ay - by) });
/** Does a straight stretch come closer than `room` to the inside of a rectangle? */
const hits = (s: Rect, r: Rect, room: number): boolean => s.x < r.x + r.w + room && s.x + s.w > r.x - room && s.y < r.y + r.h + room && s.y + s.h > r.y - room;

/** Where a line can leave a card: the point on its edge, the way it heads, and what choosing it costs. */
interface Port { at: Point; dir: number; cost: number }

/** Ports in the middle of each side, at its quarters, and level with the card at the other end. */
function portsOf(r: Rect, other: Rect, busy: Point[], inward: boolean): Port[] {
  const out: Port[] = [];
  for (let dir = 0; dir < 4; dir++) {
    const sideways = dir % 2 === 0;
    // Inside a box, the top wall is behind its name.
    if (inward && dir === 3) continue;
    const [from, size, level] = sideways ? [r.y, r.h, other.y + other.h / 2] : [r.x, r.w, other.x + other.w / 2];
    const spots = [from + size / 2, from + size / 4, from + (size * 3) / 4];
    if (level > from + 1 && level < from + size - 1) spots.push(level);
    for (const [i, s] of spots.entries()) {
      const at: Point = sideways ? [dir === 0 ? r.x + r.w : r.x, s] : [s, dir === 1 ? r.y + r.h : r.y];
      const taken = busy.some((p) => Math.hypot(p[0] - at[0], p[1] - at[1]) < 0.9);
      out.push({
        at, dir: inward ? back(dir) : dir,
        // Words fit under a card, not in the narrow strip beside it.
        cost: (i ? COST.port : 0) + (taken ? COST.busyPort : 0) + (inward && sideways ? COST.sideWall : 0),
      });
    }
  }
  return out;
}

class Heap {
  private items: { key: number; cost: number }[] = [];
  get size(): number { return this.items.length; }
  push(key: number, cost: number): void {
    const a = this.items;
    let i = a.push({ key, cost }) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (a[up].cost <= a[i].cost) break;
      [a[up], a[i]] = [a[i], a[up]];
      i = up;
    }
  }
  pop(): number {
    const a = this.items;
    const top = a[0].key;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = 2 * i + 1;
        let least = i;
        if (l < a.length && a[l].cost < a[least].cost) least = l;
        if (l + 1 < a.length && a[l + 1].cost < a[least].cost) least = l + 1;
        if (least === i) break;
        [a[least], a[i]] = [a[i], a[least]];
        i = least;
      }
    }
    return top;
  }
}

/** Stretches already drawn, found by the coordinate they share. */
type Drawn = Map<number, { at: number; from: number; to: number }[]>;
const slot = (at: number): number => Math.round(at * 2);
function alongside(drawn: Drawn, at: number, from: number, to: number): number {
  let n = 0;
  for (let k = slot(at) - 1; k <= slot(at) + 1; k++) for (const s of drawn.get(k) ?? []) if (Math.abs(s.at - at) < 0.3) n += Math.max(0, Math.min(to, s.to) - Math.max(from, s.from));
  return n;
}
function remember(rows: Drawn, columns: Drawn, points: Point[]): void {
  for (let i = 1; i < points.length; i++) {
    const s = spanOf(points[i - 1], points[i]);
    const flat = s.w >= s.h;
    const [map, at, from, to] = flat ? [rows, s.y, s.x, s.x + s.w] : [columns, s.x, s.y, s.y + s.h];
    map.set(slot(at), [...(map.get(slot(at)) ?? []), { at, from, to }]);
  }
}

/** Shortest way with few turns through the free space, or null when there is none inside `room`. */
function search(starts: Port[], ends: Port[], blocks: Rect[], target: Rect, room: Rect | null, rows: Drawn, columns: Drawn): Point[] | null {
  const stub = (p: Port): Point => [p.at[0] + DIRS[p.dir][0] * STUB, p.at[1] + DIRS[p.dir][1] * STUB];
  const open = (p: Port): boolean => !blocks.some((b) => hits(spanOf(p.at, stub(p)), b, -0.01));
  const from = starts.filter(open);
  const to = ends.filter(open);
  if (!from.length || !to.length) return null;

  const pick = (axis: 0 | 1): number[] => {
    const raw = [
      ...[...from, ...to].map((p) => stub(p)[axis]),
      ...blocks.flatMap((b) => LANES.flatMap((d) => (axis ? [b.y - d, b.y + b.h + d] : [b.x - d, b.x + b.w + d]))),
    ].filter((v) => !room || (axis ? v > room.y && v < room.y + room.h : v > room.x && v < room.x + room.w)).sort((a, b) => a - b);
    return raw.filter((v, i) => i === 0 || v - raw[i - 1] > 0.001);
  };
  const [xs, ys] = [pick(0), pick(1)];
  const find = (list: number[], v: number): number => list.findIndex((x) => Math.abs(x - v) < 0.002);
  const cell = (p: Port): number => { const [x, y] = stub(p); const [i, j] = [find(xs, x), find(ys, y)]; return i < 0 || j < 0 ? -1 : j * xs.length + i; };

  const goals = new Map<number, Port[]>();
  for (const p of to) { const c = cell(p); if (c >= 0) goals.set(c, [...(goals.get(c) ?? []), p]); }
  if (!goals.size) return null;
  const guess = (i: number, j: number): number => Math.max(0, target.x - STUB - xs[i], xs[i] - target.x - target.w - STUB) + Math.max(0, target.y - STUB - ys[j], ys[j] - target.y - target.h - STUB);

  // A state is a crossing of two lanes plus the way the line is heading there.
  const best = new Map<number, number>();
  const came = new Map<number, number>();
  const origin = new Map<number, Port>();
  const done = new Set<number>();
  const heap = new Heap();
  const GOAL = -1;
  let arrival: { state: number; port: Port } | null = null;
  let arrivalCost = Infinity;
  for (const p of from) {
    const c = cell(p);
    if (c < 0) continue;
    const state = c * 4 + p.dir;
    if (p.cost >= (best.get(state) ?? Infinity)) continue;
    best.set(state, p.cost);
    origin.set(state, p);
    heap.push(state, p.cost + guess(c % xs.length, Math.floor(c / xs.length)));
  }
  for (let n = 0; heap.size && n < LIMIT; n++) {
    const state = heap.pop();
    if (state === GOAL) break;
    if (done.has(state)) continue;
    done.add(state);
    const dir = state % 4;
    const c = (state - dir) / 4;
    const i = c % xs.length;
    const j = (c - i) / xs.length;
    const cost = best.get(state)!;
    for (const p of goals.get(c) ?? []) {
      if (dir === p.dir) continue;   // would have to turn on its heel
      const total = cost + p.cost + (dir === back(p.dir) ? 0 : COST.bend);
      if (total < arrivalCost) { arrivalCost = total; arrival = { state, port: p }; heap.push(GOAL, total); }
    }
    for (let d = 0; d < 4; d++) {
      if (d === back(dir)) continue;
      const [ni, nj] = [i + DIRS[d][0], j + DIRS[d][1]];
      if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
      const next = (nj * xs.length + ni) * 4 + d;
      if (done.has(next)) continue;
      const s = spanOf([xs[i], ys[j]], [xs[ni], ys[nj]]);
      if (blocks.some((b) => hits(s, b, CLEAR))) continue;
      const length = s.w + s.h;
      const shared = d % 2 === 0 ? alongside(rows, s.y, s.x, s.x + s.w) : alongside(columns, s.x, s.y, s.y + s.h);
      const total = cost + length + shared * COST.along + (d === dir ? 0 : COST.bend);
      if (total >= (best.get(next) ?? Infinity)) continue;
      best.set(next, total);
      came.set(next, state);
      origin.delete(next);
      heap.push(next, total + guess(ni, nj));
    }
  }
  if (!arrival) return null;

  const points: Point[] = [arrival.port.at];
  let state: number | undefined = arrival.state;
  let first = state;
  while (state !== undefined) {
    const c = Math.floor(state / 4);
    points.push([xs[c % xs.length], ys[Math.floor(c / xs.length)]]);
    first = state;
    state = came.get(state);
  }
  points.push(origin.get(first)!.at);
  return tidy(points.reverse());
}

/** Drops points in the middle of a straight stretch. */
function tidy(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const [a, b] = [out[out.length - 2], out[out.length - 1]];
    if (b && near(b[0], p[0]) && near(b[1], p[1])) continue;
    if (a && b && ((near(a[0], b[0]) && near(b[0], p[0])) || (near(a[1], b[1]) && near(b[1], p[1])))) out.pop();
    out.push(p);
  }
  return out;
}

/** Nothing free: straight across between the sides that face each other. */
function direct(a: Rect, b: Rect): Point[] {
  const [ax, ay, bx, by] = [a.x + a.w / 2, a.y + a.h / 2, b.x + b.w / 2, b.y + b.h / 2];
  const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
  if (gapX >= gapY) {
    const [from, to] = bx >= ax ? [a.x + a.w, b.x] : [a.x, b.x + b.w];
    return tidy([[from, ay], [(from + to) / 2, ay], [(from + to) / 2, by], [to, by]]);
  }
  const [from, to] = by >= ay ? [a.y + a.h, b.y] : [a.y, b.y + b.h];
  return tidy([[ax, from], [ax, (from + to) / 2], [bx, (from + to) / 2], [bx, to]]);
}

/** Positions on the canvas instead of inside the parent box. */
function flat(boxes: Map<string, Box>): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (const [id, b] of boxes) {
    const up = b.parent ? out.get(b.parent) : undefined;   // parents come first
    out.set(id, { x: b.x + (up?.x ?? 0), y: b.y + (up?.y ?? 0), w: b.width, h: b.height });
  }
  return out;
}

export interface WayInput { key: string; a: string; b: string; label: { w: number; h: number } }

export function routeWays(boxes: Map<string, Box>, ways: WayInput[]): Map<string, WayRoute> {
  const rects = flat(boxes);
  const above = (id: string): string[] => { const out: string[] = []; for (let up = boxes.get(id)?.parent; up; up = boxes.get(up)?.parent) out.push(up); return out; };
  const headOf = (r: Rect): Rect => ({ ...r, h: Math.min(r.h, HEAD) });

  const rows: Drawn = new Map();
  const columns: Drawn = new Map();
  const busy = new Map<string, Point[]>();
  const paths = new Map<string, Point[]>();
  const reach = (w: WayInput): number => { const [a, b] = [rects.get(w.a), rects.get(w.b)]; return a && b ? Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2) : 0; };

  // Neighbours first, so that they get the plain straight lines and the long ones go round.
  for (const w of [...ways].sort((x, y) => reach(x) - reach(y) || (x.key < y.key ? -1 : 1))) {
    const [a, b] = [rects.get(w.a), rects.get(w.b)];
    if (!a || !b) continue;
    const [aUp, bUp] = [above(w.a), above(w.b)];
    const around = new Set([...aUp, ...bUp]);
    const [aHolds, bHolds] = [bUp.includes(w.a), aUp.includes(w.b)];
    const blocks: Rect[] = [];
    for (const [id, r] of rects) {
      if (around.has(id)) blocks.push(headOf(r));   // a box that one of the two is in: only its name is in the way
      else if (id === w.a || id === w.b || boxes.get(id)?.parent === undefined || around.has(boxes.get(id)!.parent!)) blocks.push(r);
    }
    const shared = aHolds ? w.a : bHolds ? w.b : aUp.find((id) => bUp.includes(id));
    const room = shared ? rects.get(shared)! : null;
    const starts = portsOf(a, b, busy.get(w.a) ?? [], aHolds);
    const ends = portsOf(b, a, busy.get(w.b) ?? [], bHolds);
    const points = search(starts, ends, blocks, b, room, rows, columns) ?? (room ? search(starts, ends, blocks, b, null, rows, columns) : null) ?? direct(a, b);
    paths.set(w.key, points);
    remember(rows, columns, points);
    busy.set(w.a, [...(busy.get(w.a) ?? []), points[0]]);
    busy.set(w.b, [...(busy.get(w.b) ?? []), points[points.length - 1]]);
  }

  // Words go last, when every line is known.
  const solid = [...boxes].map(([id, b]) => (b.holds ? headOf(rects.get(id)!) : rects.get(id)!));
  const placed: Rect[] = [];
  const out = new Map<string, WayRoute>();
  for (const w of ways) {
    const points = paths.get(w.key);
    if (!points) continue;
    const others = [...paths].filter(([key]) => key !== w.key).flatMap(([, p]) => p.slice(1).map((q, i) => spanOf(p[i], q)));
    const spot = wordsOn(points, w.label, solid, placed, others);
    placed.push(spot);
    out.set(w.key, { points, label: { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2 } });
  }
  return out;
}

/** The free place on a line nearest its middle; beside the line when it has no stretch long enough. */
function wordsOn(points: Point[], { w, h }: { w: number; h: number }, solid: Rect[], placed: Rect[], others: Rect[]): Rect {
  const lengths = points.slice(1).map((p, i) => Math.abs(p[0] - points[i][0]) + Math.abs(p[1] - points[i][1]));
  const total = lengths.reduce((n, x) => n + x, 0);
  let best: Rect = { x: 0, y: 0, w, h };
  let least = Infinity;
  let done = 0;
  lengths.forEach((length, i) => {
    const [p, q] = [points[i], points[i + 1]];
    const level = near(p[1], q[1]);
    const steps = Math.max(2, Math.ceil(length / 0.5));
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const [x, y] = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      const off = level ? h / 2 + 0.25 : w / 2 + 0.35;
      for (const side of [0, 1, -1]) {
        const r = { x: x - w / 2 + (level ? 0 : side * off), y: y - h / 2 + (level ? side * off : 0), w, h };
        // On the line, some of it has to show on both sides of the words.
        const cramped = side === 0 && Math.min(t, 1 - t) * length < (level ? w : h) / 2 + (i === 0 || i === lengths.length - 1 ? 0.5 : 0);
        const cost = Math.abs(done + length * t - total / 2)
          + (side ? 6 : 0) + (cramped ? 12 : 0)
          + 400 * [...solid, ...placed].reduce((n, o) => n + overlap(r, o), 0)
          + 8 * others.filter((o) => hits(o, r, 0)).length;
        if (cost < least) { least = cost; best = r; }
      }
    }
    done += length;
  });
  return best;
}

/** SVG path with rounded corners. `scale` turns rem into canvas units. */
export function pathOf(points: Point[], scale: number, radius = 0.625): string {
  const at = ([x, y]: Point): string => `${Math.round(x * scale * 100) / 100} ${Math.round(y * scale * 100) / 100}`;
  let d = `M ${at(points[0])}`;
  for (let i = 1; i < points.length - 1; i++) {
    const [a, b, c] = [points[i - 1], points[i], points[i + 1]];
    const toward = (p: Point): Point => {
      const length = Math.abs(p[0] - b[0]) + Math.abs(p[1] - b[1]);
      const r = Math.min(radius, length / 2) / (length || 1);
      return [b[0] + (p[0] - b[0]) * r, b[1] + (p[1] - b[1]) * r];
    };
    d += ` L ${at(toward(a))} Q ${at(b)} ${at(toward(c))}`;
  }
  return `${d} L ${at(points[points.length - 1])}`;
}

/** Room for a label of this many letters, in the size of `.map-way-label`. */
export const labelSize = (text: string): { w: number; h: number } => ({ w: Math.min(16, text.length * 0.41 + 1.4), h: 1.5 });
