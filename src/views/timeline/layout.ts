// Where everything sits on the "As it happened" canvas. Pure geometry, all in rem.
//
// Left is earlier. Years are evenly spaced whatever the distance between them; a long gap gets a break
// mark. Within a year, each distinct `sort` value is one step to the right, shared by all lanes, so
// "further left" always means "earlier". Events with the same place in time are stacked.

import { bow, firstFree, overlaps, passColumns, pathOf, through, wordSpot } from '../mystery/routing.ts';
import type { Column, Crossing, Cubic, Pt, Run } from '../mystery/routing.ts';
import { STORY_TRACK } from './model.ts';
import type { Ev, Track } from './model.ts';

export type Density = 'compact' | 'comfortable';

export interface Box { x: number; y: number; w: number; h: number }

/** Events that share one moment. x0 to x1 can span several card columns when there are many. */
export interface Slot { sort?: number; ids: string[]; x0: number; x1: number }
export interface YearGroup { year: number; x0: number; x1: number; slots: Slot[] }
export interface Break { x: number; w: number; years: number }
export interface LaneBox { track: Track; y: number; h: number; empty: boolean }

export interface Layout {
  boxes: Map<string, Box>;
  lanes: LaneBox[];
  years: YearGroup[];
  breaks: Break[];
  undated: { x0: number; x1: number; slots: Map<string, Slot[]> } | null;
  beats: { x0: number; x1: number } | null;
  width: number;
  height: number;
}

export const LABEL_W = 9.5;
export const AXIS_H = 2.25;
/** Card widths. Heights are what each card's words need; `h` stands in until the card has been measured. */
export const CARD: Record<Density, { w: number; h: number }> = { compact: { w: 11, h: 5 }, comfortable: { w: 15, h: 7 } };
const BEAT = { w: 12, h: 1.875, gap: 0.5 };
const BEAT_STEP = 1.75;
/** Wide enough for the words on a line between two neighbours. */
export const STEP_GAP = 4.5;
const ROW_GAP = 0.875;
const LANE_PAD = 1.5;
const EMPTY_LANE = 4;
const EDGE = 1.25;
const YEAR_GAP = 5;
const BREAK_GAP = 7;
const BREAK_YEARS = 10;
const MAX_ROWS = 3;

/** Group events by `sort`, lowest first, unsorted last. */
function bySort(events: Ev[]): { sort?: number; events: Ev[] }[] {
  const groups = new Map<number | undefined, Ev[]>();
  for (const e of events) groups.set(e.sort, [...(groups.get(e.sort) ?? []), e]);
  return [...groups].map(([sort, list]) => ({ sort, events: list })).sort((a, b) => (a.sort === b.sort ? 0 : (a.sort ?? Infinity) < (b.sort ?? Infinity) ? -1 : 1));
}

export interface LayoutInput {
  events: Ev[];
  tracks: Track[];
  /** Beats that events lead to, in telling order. */
  beatIds: string[];
  density: Density;
  /** Measured card heights in rem, by event id. */
  heights: ReadonlyMap<string, number>;
  minWidth: number;
  minHeight: number;
}

export function layoutTimeline({ events, tracks, beatIds, density, heights: measured, minWidth, minHeight }: LayoutInput): Layout {
  const card = CARD[density];
  const step = card.w + STEP_GAP;
  const cols = (n: number) => Math.max(1, Math.ceil(n / MAX_ROWS));
  const span = (n: number) => n * step - STEP_GAP;
  const heightOf = (id: string) => measured.get(id) ?? card.h;
  /** Cards one above the other, by track. */
  const piles = new Map<string, { x: number; ids: string[]; h: number }[]>();
  const place = (list: Ev[], x: number) => {
    for (let i = 0; i < list.length; i += MAX_ROWS) {
      const ids = list.slice(i, i + MAX_ROWS).map((e) => e.id);
      const pile = { x: x + (i / MAX_ROWS) * step, ids, h: ids.reduce((n, id) => n + heightOf(id) + ROW_GAP, -ROW_GAP) };
      piles.set(list[i].track, [...(piles.get(list[i].track) ?? []), pile]);
    }
  };

  let x = LABEL_W + EDGE;

  // Undated events: each lane keeps its own order, since nothing relates one lane's order to another's.
  let undated: Layout['undated'] = null;
  if (events.some((e) => e.year === undefined)) {
    const slots = new Map<string, Slot[]>();
    let end = x;
    for (const t of tracks) {
      let at = x;
      slots.set(t.key, bySort(events.filter((e) => e.track === t.key && e.year === undefined)).map((g) => {
        const w = span(cols(g.events.length));
        place(g.events, at);
        const slot = { sort: g.sort, ids: g.events.map((e) => e.id), x0: at, x1: at + w };
        at += w + STEP_GAP;
        end = Math.max(end, slot.x1);
        return slot;
      }));
    }
    undated = { x0: x, x1: end, slots };
    x = end + YEAR_GAP;
  }

  const years: YearGroup[] = [];
  const breaks: Break[] = [];
  const distinct = [...new Set(events.flatMap((e) => (e.year === undefined ? [] : [e.year])))].sort((a, b) => a - b);
  distinct.forEach((year, i) => {
    if (i > 0) {
      const apart = year - distinct[i - 1];
      const gap = apart >= BREAK_YEARS ? BREAK_GAP : YEAR_GAP;
      if (apart >= BREAK_YEARS) breaks.push({ x, w: gap, years: apart });
      x += gap;
    }
    const x0 = x;
    const slots = bySort(events.filter((e) => e.year === year)).map((g) => {
      const lanes = tracks.map((t) => g.events.filter((e) => e.track === t.key));
      const w = span(Math.max(...lanes.map((l) => cols(l.length))));
      for (const l of lanes) place(l, x);
      const slot = { sort: g.sort, ids: g.events.map((e) => e.id), x0: x, x1: x + w };
      x += w + STEP_GAP;
      return slot;
    });
    x -= STEP_GAP;
    years.push({ year, x0, x1: x, slots });
  });

  const showBeats = beatIds.length > 0 && tracks.some((t) => t.key === STORY_TRACK);
  const heights = tracks.map((t) => {
    const cards = Math.max(EMPTY_LANE, ...(piles.get(t.key) ?? []).map((p) => p.h));
    const b = Math.min(MAX_ROWS, beatIds.length);
    return Math.max(cards, showBeats && t.key === STORY_TRACK ? b * (BEAT.h + BEAT.gap) - BEAT.gap : 0) + 2 * LANE_PAD;
  });
  const natural = AXIS_H + heights.reduce((a, b) => a + b, 0);
  const extra = tracks.length ? Math.max(0, minHeight - natural) / tracks.length : 0;

  const boxes = new Map<string, Box>();
  let y = AXIS_H;
  const lanes: LaneBox[] = tracks.map((track, i) => {
    const h = heights[i] + extra;
    const mine = piles.get(track.key) ?? [];
    // Every pile is centred on the lane, so a line between two neighbours runs level.
    for (const pile of mine) {
      let top = y + (h - pile.h) / 2;
      for (const id of pile.ids) {
        boxes.set(id, { x: pile.x, y: top, w: card.w, h: heightOf(id) });
        top += heightOf(id) + ROW_GAP;
      }
    }
    const lane = { track, y, h, empty: mine.length === 0 };
    y += h;
    return lane;
  });

  let beats: Layout['beats'] = null;
  const story = lanes.find((l) => l.track.key === STORY_TRACK);
  if (showBeats && story) {
    x += events.length ? YEAR_GAP : 0;
    const x0 = x;
    const perColumn = Math.max(1, Math.floor((story.h - 2 * LANE_PAD + BEAT.gap) / (BEAT.h + BEAT.gap)));
    const used = Math.min(perColumn, beatIds.length);
    const top = story.y + (story.h - (used * (BEAT.h + BEAT.gap) - BEAT.gap)) / 2;
    beatIds.forEach((id, i) => {
      boxes.set(id, { x: x0 + Math.floor(i / perColumn) * (BEAT.w + BEAT_STEP), y: top + (i % perColumn) * (BEAT.h + BEAT.gap), w: BEAT.w, h: BEAT.h });
    });
    x = x0 + Math.ceil(beatIds.length / perColumn) * (BEAT.w + BEAT_STEP) - BEAT_STEP;
    beats = { x0, x1: x };
  }

  return { boxes, lanes, years, breaks, undated, beats, width: Math.max(minWidth, x + 4), height: Math.max(y, minHeight) };
}

// ───────────────────────── lines ─────────────────────────

/** A "leads to" line: its stretches from the card it leaves to the card it runs into, and the arrow head there. */
export interface Curve { d: string; head: string; line: Cubic[]; /** The point of the arrow, and whether it points right (1) or left (-1). */ tip: Pt; dir: 1 | -1 }

/** Kept free between a line and a card it goes past, between two lines round the same card, and before and after a column. */
const PASSING = { clear: 0.5, lane: 0.375, reach: 0.5 };
/** From the words on a line to the card the line runs into: the arrow head fits in between. */
const WORD_GAP = 0.625;

const n2 = (n: number): string => String(Math.round(n * 1000) / 1000);
/** Arrow head with its tip at (x, y), pointing right (1) or left (-1). */
const headAt = (x: number, y: number, dir: 1 | -1): string => `M ${n2(x)} ${n2(y)} l ${-0.5 * dir} -0.28 v 0.56 z`;

const made = (line: Cubic[], tip: Pt, dir: 1 | -1): Curve => ({ d: pathOf(line), head: headAt(tip[0], tip[1], dir), line, tip, dir });
const middle = (b: Box): number => b.y + b.h / 2;
/** Where a line meets a card that it reaches from the right, or leaves to the left: a quarter below the middle, clear of the lines that go the usual way. */
const low = (b: Box): number => b.y + b.h * 0.75;

/** A line from the side of one box to the side of another that never doubles back through either. `via` is its way through the columns in between, from left to right. */
export function curveBetween(a: Box, b: Box, via: Crossing[] = []): Curve {
  const [ar, br] = [a.x + a.w, b.x + b.w];
  if (b.x >= ar) return made(through([ar, middle(a)], via, [b.x - 0.4, middle(b)]), [b.x, middle(b)], 1);
  if (br <= a.x) return made(through([a.x, low(a)], [...via].reverse(), [br + 0.4, low(b)]), [br, low(b)], -1);
  // Same moment: leave and arrive on the right.
  return made([bow([ar, middle(a)], [br + 0.4, low(b)], Math.max(ar, br) + 2.75)], [br, low(b)], -1);
}

/**
 * Every line at once, each clear of the cards that stand between its two ends: it goes through the room between two lanes,
 * or over or under the cards in its way. `within` are the heights the lines have to stay between.
 */
export function curvesBetween(pairs: { key: string; a: Box; b: Box }[], boxes: Iterable<Box>, within: [number, number]): Map<string, Curve> {
  const columns = new Map<string, Column>();
  for (const box of boxes) {
    const key = `${box.x}|${box.w}`;
    const column = columns.get(key) ?? { x: box.x, width: box.w, cards: [] };
    column.cards.push({ top: box.y, bottom: box.y + box.h });
    columns.set(key, column);
  }
  // The way through the columns is worked out from left to right, whichever way the line points.
  const runs = pairs.flatMap(({ key, a, b }): Run[] => {
    if (b.x >= a.x + a.w) return [{ id: key, from: [a.x + a.w, middle(a)], to: [b.x, middle(b)] }];
    if (b.x + b.w <= a.x) return [{ id: key, from: [b.x + b.w, low(b)], to: [a.x, low(a)] }];
    return [];
  });
  const ways = passColumns(runs, [...columns.values()], { ...PASSING, within });
  return new Map(pairs.map(({ key, a, b }) => [key, curveBetween(a, b, ways.get(key))]));
}

/**
 * Where the words on a line go: on the line, right beside the card it runs into. When something else is there already,
 * the nearest free place further back along the line; when the whole line is taken, above or below the place beside the card.
 */
export function wordsOn(curve: Curve, w: number, h: number, taken: Box[]): Box {
  const beside = (step: number): Box => ({ x: curve.dir === 1 ? curve.tip[0] - WORD_GAP - w : curve.tip[0] + WORD_GAP, y: curve.tip[1] - h / 2 - step * (h + 0.25), w, h });
  if (!taken.some((o) => overlaps(beside(0), o))) return beside(0);
  return wordSpot(curve.line, w, h, taken, 1) ?? firstFree(beside, taken);
}

// ───────────────────────── dropping an event somewhere ─────────────────────────

export interface Drop {
  track: string;
  /** undefined = undated; 'keep' when there is no date on the axis to snap to. */
  year: number | undefined | 'keep';
  slots: Slot[];
  /** Join slots[at], or go in front of slots[at] (at = slots.length: after the last one). */
  join: boolean;
  at: number;
  mark: Box;
}

const distance = (x: number, r: { x0: number; x1: number }): number => (x < r.x0 ? r.x0 - x : x > r.x1 ? x - r.x1 : 0);

const inUndated = (l: Layout, x: number): boolean => !!l.undated && (l.years.length === 0 || x < l.undated.x1 + YEAR_GAP / 2);

/** The year an empty spot belongs to. */
export function yearAt(l: Layout, x: number): number | undefined {
  if (inUndated(l, x) || l.years.length === 0) return undefined;
  return l.years.reduce((best, y) => (distance(x, y) < distance(x, best) ? y : best)).year;
}

export function dropAt(l: Layout, x: number, y: number): Drop | null {
  if (!l.lanes.length) return null;
  const lane = l.lanes.find((r) => y < r.y + r.h) ?? l.lanes[l.lanes.length - 1];
  const strip = (x0: number, x1: number): Box => ({ x: x0, y: lane.y + 0.375, w: x1 - x0, h: lane.h - 0.75 });
  const track = lane.track.key;
  if (!l.undated && l.years.length === 0) return { track, year: 'keep', slots: [], join: true, at: 0, mark: strip(LABEL_W + 0.5, l.width - 0.5) };

  const undated = inUndated(l, x);
  const year = undated ? undefined : yearAt(l, x);
  const slots = undated ? l.undated?.slots.get(track) ?? [] : l.years.find((g) => g.year === year)?.slots ?? [];
  if (!slots.length) return { track, year, slots, join: true, at: 0, mark: strip((l.undated?.x0 ?? LABEL_W) - 0.5, (l.undated?.x1 ?? l.width) + 0.5) };

  const bar = (at: number): Drop => ({ track, year, slots, join: false, at, mark: strip(at, at) });
  for (let i = 0; i < slots.length; i++) {
    const s = slots[i];
    const quarter = Math.min(3, (s.x1 - s.x0) / 4);
    if (x < s.x0 + quarter) {
      const drop = bar(i);
      const left = i === 0 ? s.x0 - STEP_GAP / 2 : (slots[i - 1].x1 + s.x0) / 2;
      return { ...drop, mark: strip(left - 0.0625, left + 0.0625) };
    }
    if (x <= s.x1 - quarter) return { track, year, slots, join: true, at: i, mark: strip(s.x0 - 0.5, s.x1 + 0.5) };
  }
  const end = slots[slots.length - 1].x1 + STEP_GAP / 2;
  return { ...bar(slots.length), mark: strip(end - 0.0625, end + 0.0625) };
}

export type Moves = Map<string, Record<string, unknown>>;

/** What has to be written for a drop. Neighbours are only touched when there is no number left between them. */
export function planDrop(ev: Ev, drop: Drop): Moves {
  const moves: Moves = new Map();
  const write = (id: string, patch: Record<string, unknown>) => moves.set(id, { ...moves.get(id), ...patch });
  if (drop.track !== ev.track) write(ev.id, { track: drop.track || null });
  const year = drop.year === 'keep' ? ev.year : drop.year;
  if (year !== ev.year) write(ev.id, { year: year ?? null });

  const setSort = (sort: number | undefined) => { if (sort !== ev.sort) write(ev.id, { sort: sort ?? null }); };
  if (drop.year === 'keep') return moves;
  if (drop.join) {
    const slot = drop.slots[drop.at];
    if (!slot) { if (year !== ev.year) setSort(undefined); } else if (!slot.ids.includes(ev.id)) setSort(slot.sort);
    return moves;
  }

  const rest = (list: Slot[]) => list.map((s) => ({ sort: s.sort, ids: s.ids.filter((id) => id !== ev.id) })).filter((s) => s.ids.length);
  const before = rest(drop.slots.slice(0, drop.at));
  const after = rest(drop.slots.slice(drop.at));
  const prev = before[before.length - 1];
  const next = after[0];
  if (!prev && !next) { if (year !== ev.year) setSort(undefined); return moves; }

  if (prev && prev.sort === undefined) {
    // Unsorted events come last, so to put something after them they need a number of their own.
    const base = Math.floor(before[before.length - 2]?.sort ?? 0) + 1;
    for (const id of prev.ids) write(id, { sort: base });
    setSort(base + 1);
  } else if (!prev) setSort(next?.sort === undefined ? 1 : Math.ceil(next.sort) - 1);
  else if (next?.sort === undefined) setSort(Math.floor(prev.sort ?? 0) + 1);
  else {
    const [lo, hi] = [prev.sort ?? 0, next.sort];
    const whole = Math.floor(lo) + 1;
    const middle = Math.round(((lo + hi) / 2) * 1000) / 1000;
    if (whole < hi) setSort(whole);
    else if (middle > lo && middle < hi) setSort(middle);
    else {
      before.forEach((s, i) => s.ids.forEach((id) => write(id, { sort: i + 1 })));
      setSort(before.length + 1);
      after.forEach((s, i) => { if (s.sort !== undefined) s.ids.forEach((id) => write(id, { sort: before.length + 2 + i })); });
    }
  }
  return moves;
}
