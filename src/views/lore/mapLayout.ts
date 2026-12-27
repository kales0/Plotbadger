// Where facts stand on the map. Pure; numbers are rem.

import type { Entity } from '../../../shared/types.ts';
import type { FieldOption } from '../../../shared/schema.ts';
import { layoutGraph } from '../../canvas/index.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { asString, clamp } from '../../lib/util.ts';
import { bow, firstFree, passColumns, pointOn, through, wordSpot } from '../mystery/routing.ts';
import type { Column, Crossing, Cubic, Pt, Rect, Run } from '../mystery/routing.ts';
import { hasProblem, matchesFact } from './loreModel.ts';
import type { Fact, Lore } from './loreModel.ts';

export const FACT_W = 17;
const GAP = 1;
const COLUMN = FACT_W + 5;
/** Kept free between a line and a card it goes past, between two lines round the same card, and before and after a column. */
const PASSING = { clear: 0.625, lane: 0.5, reach: 0.75 };
/** Room the words on a line take: "rests on" and "in tension with", and their height. */
const WORDS = { rests: 4, tension: 6.5, h: 1.5 };
/** From the end of "rests on" to the fact it stands beside. */
const WORD_GAP = 0.75;
/** Kept free between words and a card. */
const WORD_AIR = 0.3;
/** Between a fact and one hung under it: room for the words on the line between them. */
const HANG_GAP = 3.25;
/** How far a line between two facts of one column bows out to the right: far enough for its words to stand clear of the cards. */
export const bowOut = (dy: number): number => 5 + Math.min(Math.abs(dy) * 0.05, 1);

export interface MapFilter { category: string[]; certainty: string[]; problems: boolean; search: string }

export interface MapSpot { id: string; x: number; y: number; dim: boolean }
export interface MapHead { key: string; category: string; label: string; count: number; x: number; y: number }
export interface MapLine {
  id: string; from: string; to: string; kind: 'rests' | 'tension'; dim: boolean;
  /**
   * How the line is drawn. `across`: from the right edge of `source` to the left edge of `target`. `bow`: two facts of one column,
   * from right edge to right edge. `down`: from the bottom of `source` straight to the top of `target`, which stands under it.
   */
  shape: 'across' | 'bow' | 'down';
  source: string; target: string;
  /** How far below (or, less than 0, above) the middle of its card each end meets the edge. Not for `down`. */
  startDy: number; endDy: number;
  /** For `down`: where the line runs. */
  drop?: { x: number; y1: number; y2: number };
  /** Its way through the columns in between, from left to right. */
  via: Crossing[];
  /** Where its words stand: `end` is their right end, beside the fact that rests on the other; `middle` is their centre. Missing when another line carries the words for this one too. */
  word?: { x: number; y: number; at: 'end' | 'middle' };
  /** The fact whose one "rests on" stands for this line and the others that run into it. */
  shares?: string;
}
type Tie = Pick<MapLine, 'id' | 'from' | 'to' | 'kind' | 'dim'>;

/**
 * Close to what the browser will measure, for the moment before it has measured. `weak` is the number of warnings on the card;
 * with `more` the chips at the foot (in tension, unreasoned) do not fit on one row.
 */
export function factHeight(e: Entity, weak = 0, more = false): number {
  const lines = (text: string, per: number, max: number) => (text ? clamp(Math.ceil(text.length / per), 1, max) : 0);
  return 3.35 + lines(asString(e.name), 30, 3) * 1.14 + lines(asString(e.summary), 40, 4) * 1.17 + weak * 2.6 + (more ? 1.75 : 0);
}

/**
 * Facts that are only in tension with others, each hung under the fact it clashes with: `under` lists them from the top down for
 * every fact that has some. They are not part of what rests on what, so they stay out of the columns that show that. Those
 * that clash only with each other form stacks of their own, named in `apart` by the fact at the top.
 */
function hangTensions(ties: Tie[], rested: Set<string>): { under: Map<string, string[]>; apart: string[] } {
  const tensions = ties.filter((l) => l.kind === 'tension');
  const partners = (id: string): string[] => tensions.flatMap((l) => (l.from === id ? [l.to] : l.to === id ? [l.from] : []));
  const topOf = new Map<string, string>();
  const under = new Map<string, string[]>();
  const apart: string[] = [];
  let left = [...new Set(tensions.flatMap((l) => [l.from, l.to]))].filter((id) => !rested.has(id));
  while (left.length) {
    let joined = false;
    for (const id of left) {
      const top = partners(id).map((p) => (rested.has(p) ? p : topOf.get(p))).find((p) => p !== undefined);
      if (top === undefined) continue;
      topOf.set(id, top);
      under.set(top, [...(under.get(top) ?? []), id]);
      joined = true;
    }
    left = left.filter((id) => !topOf.has(id));
    // Nothing of what is left clashes with a fact that has a place: the first of them starts a stack of its own.
    if (!joined && left.length) { const top = left.shift()!; topOf.set(top, top); apart.push(top); }
  }
  return { under, apart };
}

/**
 * The way of every line between the cards, clear of the cards in between, and where its words stand, clear of cards and of other words.
 * `stacks` are the facts that stand above each other with their tensions, from the top down; `blocks` is what the lines between
 * columns have to go round.
 */
function drawLines(ties: Tie[], cards: Map<string, Rect>, stacks: string[][], blocks: Rect[]): MapLine[] {
  const middle = (c: Rect): number => c.y + c.h / 2;
  const columns = new Map<number, Column>();
  for (const c of blocks) {
    const column = columns.get(c.x) ?? { x: c.x, width: c.w, cards: [] };
    column.cards.push({ top: c.y, bottom: c.y + c.h });
    columns.set(c.x, column);
  }
  const next = new Map(stacks.flatMap((stack) => stack.slice(1).map((id, i): [string, string] => [stack[i], id])));
  // A tension between a fact and the one hung right under it runs straight down. Otherwise a line runs from the fact on the left
  // to the fact on the right, and two facts of one column are joined by a bow on their right.
  const drawn = ties.map((l) => {
    const [a, b] = [cards.get(l.from)!, cards.get(l.to)!];
    if (l.kind === 'tension' && (next.get(l.from) === l.to || next.get(l.to) === l.from)) {
      const [source, target] = next.get(l.from) === l.to ? [l.from, l.to] : [l.to, l.from];
      return { ...l, source, target, shape: 'down' as const };
    }
    const bowed = Math.abs(b.x - a.x) < 1;
    const [source, target] = bowed || b.x > a.x ? [l.from, l.to] : [l.to, l.from];
    return { ...l, source, target, shape: bowed ? 'bow' as const : 'across' as const };
  });
  type Drawn = (typeof drawn)[number];
  const ends = (l: Drawn): [Rect, Rect] => [cards.get(l.source)!, cards.get(l.target)!];
  // The heights at which the two ends meet their cards. "Rests on" lines meet a card in the middle of its side. A tension keeps
  // a quarter of the card away from there, so that it is not taken for one of them; the two ends of a bow face each other.
  const meets = (l: Drawn): [number, number] => {
    const [s, t] = ends(l);
    if (l.kind !== 'tension') return [middle(s), middle(t)];
    const down = l.shape !== 'bow' || s.y < t.y;
    return [s.y + s.h * (down ? 0.75 : 0.25), t.y + t.h * (l.shape === 'bow' && down ? 0.25 : 0.75)];
  };
  const ways = passColumns(drawn.filter((l) => l.shape === 'across').map((l): Run => {
    const [[s, t], [sy, ty]] = [ends(l), meets(l)];
    return { id: l.id, from: [s.x + s.w, sy], to: [t.x, ty] };
  }), [...columns.values()], PASSING);

  const taken: Rect[] = [...cards.values()].map((c) => ({ x: c.x - WORD_AIR, y: c.y - WORD_AIR, w: c.w + 2 * WORD_AIR, h: c.h + 2 * WORD_AIR }));
  const words = new Map<string, MapLine['word']>();
  const drops = new Map<string, NonNullable<MapLine['drop']>>();
  // "rests on" stands once beside the fact that rests on the others, where their lines run into it.
  const sharing = (l: Drawn): boolean => l.kind === 'rests' && l.shape === 'across' && l.target === l.to;
  const said = new Set<string>();
  for (const l of drawn) {
    if (!sharing(l) || said.has(l.to)) continue;
    said.add(l.to);
    const t = cards.get(l.to)!;
    words.set(l.id, { x: t.x - WORD_GAP, y: middle(t), at: 'end' });
    taken.push({ x: t.x - WORD_GAP - WORDS.rests, y: middle(t) - WORDS.h / 2, w: WORDS.rests, h: WORDS.h });
  }
  // A line straight down has its words halfway, in the room left between the two facts.
  for (const l of drawn) {
    if (l.shape !== 'down') continue;
    const [s, t] = ends(l);
    const drop = { x: s.x + s.w / 2, y1: s.y + s.h, y2: t.y };
    drops.set(l.id, drop);
    words.set(l.id, { x: drop.x, y: (drop.y1 + drop.y2) / 2, at: 'middle' });
    taken.push({ x: drop.x - WORDS.tension / 2, y: (drop.y1 + drop.y2 - WORDS.h) / 2, w: WORDS.tension, h: WORDS.h });
  }
  // The words of the other lines stand on the line, as near its middle as there is room.
  for (const l of drawn) {
    if (sharing(l) || l.shape === 'down') continue;
    const [[s, t], [sy, ty]] = [ends(l), meets(l)];
    const start: Pt = [s.x + s.w, sy];
    const line: Cubic[] = l.shape === 'bow'
      ? [bow(start, [t.x + t.w, ty], Math.max(s.x + s.w, t.x + t.w) + bowOut(ty - sy))]
      : through(start, ways.get(l.id) ?? [], [t.x, ty]);
    // With no free place on the line, above or below its middle.
    const [w, h] = [WORDS[l.kind], WORDS.h];
    const [x, y] = pointOn(line[Math.floor(line.length / 2)], line.length % 2 ? 0.5 : 0);
    const spot = wordSpot(line, w, h, taken) ?? firstFree((step) => ({ x: x - w / 2, y: y - h / 2 - step * (h + 0.25), w, h }), taken);
    taken.push(spot);
    words.set(l.id, { x: spot.x + spot.w / 2, y: spot.y + spot.h / 2, at: 'middle' });
  }
  return drawn.map((l): MapLine => {
    const [[s, t], [sy, ty]] = [ends(l), meets(l)];
    return { ...l, startDy: sy - middle(s), endDy: ty - middle(t), drop: drops.get(l.id), via: ways.get(l.id) ?? [], word: words.get(l.id), shares: sharing(l) ? l.to : undefined };
  });
}

/**
 * `categories` are the columns, in order. `focus` brings facts of the story focus to the top of the columns below; lines between facts
 * that `view` fades go quiet. `measured` gives the height of a card as the browser drew it, in rem, once it has one.
 */
export function arrangeLore(lore: Lore, filter: MapFilter, categories: FieldOption[], focus: StoryFocus, view: StoryFocus, measured?: (id: string) => number | undefined): { spots: MapSpot[]; heads: MapHead[]; lines: MapLine[]; matching: number; looseY: number | null } {
  const picks = (f: Fact) => (!filter.category.length || filter.category.includes(f.category)) && (!filter.certainty.length || filter.certainty.includes(f.certainty)) && (!filter.problems || hasProblem(f));
  const chosen = lore.facts.filter(picks);
  const matching = new Set(chosen.map((f) => f.id));
  // What a chosen fact rests on or clashes with stays visible, faded, or its lines would lead nowhere.
  const context = new Set(chosen.flatMap((f) => [...f.restsOn, ...f.tensions]).filter((id) => !matching.has(id)));
  const entities = new Map<string, Entity>();
  for (const f of lore.facts) if (matching.has(f.id) || context.has(f.id)) entities.set(f.id, f.e);
  for (const e of lore.cut) if (context.has(e.id)) entities.set(e.id, e);

  const found = (id: string) => { const f = lore.byId.get(id); return matching.has(id) && (!filter.search || (!!f && matchesFact(f, filter.search))); };
  const quiet = (a: string, b: string) => (!found(a) && !found(b)) || (view.level(a) === 'out' && view.level(b) === 'out');
  const ties: Tie[] = [];
  for (const id of entities.keys()) for (const on of lore.byId.get(id)?.restsOn ?? []) {
    if (entities.has(on)) ties.push({ id: `${id}>${on}`, from: on, to: id, kind: 'rests', dim: quiet(id, on) });
  }
  const rested = new Set(ties.flatMap((l) => [l.from, l.to]));
  for (const [a, b] of lore.pairs) if (entities.has(a.id) && entities.has(b.id)) ties.push({ id: `${a.id}~${b.id}`, from: a.id, to: b.id, kind: 'tension', dim: quiet(a.id, b.id) });

  const height = (e: Entity): number => {
    const f = lore.byId.get(e.id);
    return measured?.(e.id) ?? factHeight(e, f?.weak.length, !!f && (f.tensions.length > 0 || f.bare));
  };
  // Every fact with a line to another stands in the diagram. The columns are for what rests on what, foundations on the left.
  // A fact that is only in tension with others is hung under one of them, joined to it by a line straight down.
  const tied = new Set(ties.flatMap((l) => [l.from, l.to]));
  const { under, apart } = hangTensions(ties, rested);
  const stackOf = (top: string): string[] => [top, ...(under.get(top) ?? [])];
  const tallOf = (id: string): number => height(entities.get(id)!);
  const stackTall = (top: string): number => stackOf(top).reduce((n, id) => n + tallOf(id) + HANG_GAP, -HANG_GAP);
  const spots: MapSpot[] = [];
  const cards = new Map<string, Rect>();
  const blocks: Rect[] = [];
  let bottom = 0;
  let right = 0;
  const stand = (top: string, x: number, y: number): void => {
    let at = y;
    for (const id of stackOf(top)) {
      spots.push({ id, x, y: at, dim: !found(id) });
      cards.set(id, { x, y: at, w: FACT_W, h: tallOf(id) });
      at += tallOf(id) + HANG_GAP;
    }
    bottom = Math.max(bottom, at - HANG_GAP);
    right = Math.max(right, x + FACT_W);
  };
  const chain = [...entities.values()].filter((e) => rested.has(e.id));
  if (chain.length) {
    // Each fact takes the room of everything hung under it, so that the columns leave that room free.
    const at = layoutGraph(chain.map((e) => ({ id: e.id, width: FACT_W, height: stackTall(e.id) })), ties.filter((l) => l.kind === 'rests').map((l) => ({ source: l.from, target: l.to })), { direction: 'LR', nodeGap: 2.5, rankGap: 9 });
    for (const e of chain) {
      const p = at.get(e.id) ?? { x: 0, y: 0 };
      stand(e.id, p.x, p.y);
      blocks.push({ ...p, w: FACT_W, h: stackTall(e.id) });
    }
  }
  // Facts that clash only with each other stand under the diagram, apart from its columns.
  const apartY = chain.length ? bottom + 3.5 : 0;
  apart.forEach((top, i) => stand(top, i * (FACT_W + 9), apartY));
  const lines = cards.size ? drawLines(ties, cards, [...chain.map((e) => e.id), ...apart].map(stackOf), blocks) : [];
  const anyTied = cards.size > 0;

  const loose = focus.sort([...entities.values()].filter((e) => !tied.has(e.id)));
  const heads: MapHead[] = [];
  if (!loose.length) return { spots, heads, lines, matching: matching.size, looseY: null };
  const looseY = anyTied ? bottom + 3.5 : null;
  const top = looseY === null ? 0 : looseY + 2.5;
  const groups = [...categories.map((c) => ({ value: c.value, label: c.label })), { value: '', label: 'No category' }]
    .map((c) => ({ ...c, items: loose.filter((e) => (categories.some((x) => x.value === e.category) ? asString(e.category) : '') === c.value) })).filter((g) => g.items.length)
    .sort((a, b) => focus.rank(a.items[0].id) - focus.rank(b.items[0].id));
  const tall = groups.map((g) => 2.25 + g.items.reduce((n, e) => n + height(e) + GAP, 0) + 1.5);
  const columns = Math.min(groups.length, Math.max(3, Math.round(right / COLUMN), Math.ceil(Math.sqrt(tall.reduce((a, b) => a + b, 0) * 1.7 / COLUMN))));
  const ends = Array.from({ length: columns }, () => top);
  groups.forEach((g, i) => {
    // Categories in order along the first row, then each under the shortest column.
    const c = i < columns ? i : ends.indexOf(Math.min(...ends));
    const x = c * COLUMN;
    let y = ends[c];
    heads.push({ key: g.value || '-', category: g.value, label: g.label, count: g.items.length, x, y });
    y += 2.25;
    for (const e of g.items) { spots.push({ id: e.id, x, y, dim: !found(e.id) }); y += height(e) + GAP; }
    ends[c] = y + 1.5;
  });
  return { spots, heads, lines, matching: matching.size, looseY };
}
