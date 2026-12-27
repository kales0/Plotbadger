// Ways for lines through columns of cards, shared by the mystery board, the lore map and the timeline.
// Pure geometry in whatever unit the caller uses.

export type Pt = [x: number, y: number];
/** One curved stretch of a line: start, two control points, end. */
export type Cubic = [Pt, Pt, Pt, Pt];

/** Cards that stand above each other. */
export interface Column { x: number; width: number; cards: { top: number; bottom: number }[] }
/** A line from the right edge of the card on the left to the left edge of the card on the right. */
export interface Run { id: string; from: Pt; to: Pt }
/** Where a line passes through a column on its way: level at height `y` between `from` and `to`. */
export interface Crossing { from: number; to: number; y: number }

export interface Clearance {
  /** Kept free above and below a card that a line goes past. */
  clear: number;
  /** Between lines that go round the same card on the same side. */
  lane: number;
  /** How far before and after a column a line that passes through it runs level. */
  reach: number;
  /** Lines stay between these two heights. */
  within?: [top: number, bottom: number];
}

/**
 * The way each line takes through the columns between its two cards, so that it never runs behind a card. A line keeps
 * to the straight way where that is free; where a card stands in it, the line goes over or under the card, whichever is
 * nearer, and lines that go round the same card run side by side. Lines that pass no column are not in the result.
 */
export function passColumns(runs: Run[], columns: Column[], { clear, lane, reach, within }: Clearance): Map<string, Crossing[]> {
  const out = new Map<string, Crossing[]>();
  const pass = (run: Run, c: Column, y: number): void => {
    out.set(run.id, [...(out.get(run.id) ?? []), { from: c.x - reach, to: c.x + c.width + reach, y }]);
  };
  // From left to right, so that the crossings of a line come out in the order it passes them.
  for (const c of [...columns].sort((p, q) => p.x - q.x)) {
    // Where each line would pass this column if nothing stood in the way.
    const wish = runs.filter((r) => c.x - reach > r.from[0] && c.x + c.width + reach < r.to[0])
      .map((run) => ({ run, y: run.from[1] + ((run.to[1] - run.from[1]) * (c.x + c.width / 2 - run.from[0])) / (run.to[0] - run.from[0]) }));
    if (!wish.length) continue;
    // The stretches of the column that are taken: each card with some air around it. Cards too close for a line count as one.
    const taken: [number, number][] = [];
    for (const card of c.cards.map((k): [number, number] => [k.top - clear, k.bottom + clear]).sort((p, q) => p[0] - q[0])) {
      const before = taken[taken.length - 1];
      if (before && card[0] <= before[1]) before[1] = Math.max(before[1], card[1]);
      else taken.push(card);
    }
    const round = new Map<string, typeof wish>();
    for (const w of wish) {
      const i = taken.findIndex(([top, bottom]) => w.y > top && w.y < bottom);
      if (i < 0) { pass(w.run, c, w.y); continue; }
      const key = `${i}:${w.y - taken[i][0] <= taken[i][1] - w.y ? 'over' : 'under'}`;
      round.set(key, [...(round.get(key) ?? []), w]);
    }
    for (const [key, group] of round) {
      const i = Number(key.split(':')[0]);
      const over = key.endsWith('over');
      const [top, bottom] = taken[i];
      // Half of the free stretch to the next card: lines going round that one may need the other half.
      const room = over
        ? (i > 0 ? (top - taken[i - 1][1]) / 2 : within ? top - within[0] : Infinity)
        : (i < taken.length - 1 ? (taken[i + 1][0] - bottom) / 2 : within ? within[1] - bottom : Infinity);
      const apart = group.length > 1 ? Math.max(0, Math.min(lane, room / (group.length - 1))) : 0;
      // They keep their order from top to bottom, so they do not cross each other on the way round.
      group.sort((p, q) => p.y - q.y || p.run.id.localeCompare(q.run.id));
      group.forEach((w, n) => pass(w.run, c, over ? top - (group.length - 1 - n) * apart : bottom + n * apart));
    }
  }
  return out;
}

/** From one point to the next, leaving and arriving level. Works in either direction. */
export function sweep(p: Pt, q: Pt): Cubic {
  const bend = (q[0] - p[0]) / 2;
  return [p, [p[0] + bend, p[1]], [q[0] - bend, q[1]], q];
}

/** The whole line as curved stretches: from `start` through its crossings, given in the order it passes them, to `end`. */
export function through(start: Pt, via: Crossing[], end: Pt): Cubic[] {
  const forward = end[0] >= start[0];
  const out: Cubic[] = [];
  let at = start;
  for (const v of via) {
    const [first, last]: [Pt, Pt] = forward ? [[v.from, v.y], [v.to, v.y]] : [[v.to, v.y], [v.from, v.y]];
    out.push(sweep(at, first), sweep(first, last));
    at = last;
  }
  out.push(sweep(at, end));
  return out;
}

/** A line that leaves and arrives on the same side: out to `x` and back. */
export const bow = (start: Pt, end: Pt, x: number): Cubic => [start, [x, start[1]], [x, end[1]], end];

const n3 = (n: number): string => String(Math.round(n * 1000) / 1000);
/** The `d` of an SVG path. */
export function pathOf(line: Cubic[]): string {
  if (!line.length) return '';
  return `M${n3(line[0][0][0])},${n3(line[0][0][1])}` + line.map(([, b, c, d]) => ` C${n3(b[0])},${n3(b[1])} ${n3(c[0])},${n3(c[1])} ${n3(d[0])},${n3(d[1])}`).join('');
}

export function pointOn([a, b, c, d]: Cubic, t: number): Pt {
  const u = 1 - t;
  const mix = (i: 0 | 1): number => u * u * u * a[i] + 3 * u * u * t * b[i] + 3 * u * t * t * c[i] + t * t * t * d[i];
  return [mix(0), mix(1)];
}

/** Points along a line from its start to its end, `per` to each stretch. */
export function pointsOn(line: Cubic[], per = 10): Pt[] {
  const out: Pt[] = [];
  for (const part of line) for (let i = 0; i < per; i++) out.push(pointOn(part, i / per));
  if (line.length) out.push(line[line.length - 1][3]);
  return out;
}

export interface Rect { x: number; y: number; w: number; h: number }
export const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where the words on a line go: a box of `w` by `h` centred on the line, clear of everything in `taken`. Looks outwards
 * from the point `first` (0 = start of the line, 1 = its end). Null when no place on the line is free.
 */
export function wordSpot(line: Cubic[], w: number, h: number, taken: Rect[], first = 0.5): Rect | null {
  const points = pointsOn(line);
  const start = Math.round(first * (points.length - 1));
  for (let step = 0; step < points.length; step++) {
    for (const i of [start + step, start - step]) {
      if (i < 0 || i >= points.length) continue;
      const spot = { x: points[i][0] - w / 2, y: points[i][1] - h / 2, w, h };
      if (!taken.some((o) => overlaps(spot, o))) return spot;
    }
  }
  return null;
}

/** The first of the boxes `at(0)`, `at(1)`, `at(-1)`, `at(2)`… that is clear of everything in `taken`; `at(0)` when none of the first few is. */
export function firstFree(at: (step: number) => Rect, taken: Rect[], tries = 4): Rect {
  for (let n = 0; n <= tries; n++) {
    for (const step of n ? [n, -n] : [0]) {
      const spot = at(step);
      if (!taken.some((o) => overlaps(spot, o))) return spot;
    }
  }
  return at(0);
}
