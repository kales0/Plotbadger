// Where everything goes in the two Connections canvases. Pure; all numbers are rem.

import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { asNumber, asString, clamp } from '../../lib/util.ts';
import { actOfBeat, groupByType } from './ties.ts';
import type { Reached, Web } from './ties.ts';

export interface Box { x: number; y: number; w: number; h: number }

// ───────────────────────── one entry and what surrounds it ─────────────────────────

export interface Spot extends Box { id: string; hop: number; /** Shows its summary. */ rich: boolean }
export interface Heading { key: string; x: number; y: number; w: number; type: CollectionKey; /** Only on the first piece of a group that continues in another column. */ count?: number; act?: string }

const FOCUS_W = 19;
const SPOT_W = 14.5;
const RICH_H = 4.75;
const PLAIN_H = 2.25;
const HEAD_H = 1.75;
const ACT_H = 1.25;
const GAP = 0.625;
const GROUP_GAP = 1.25;

const focusHeight = (e: Entity | undefined): number => {
  const lines = (n: number, per: number, max: number) => (n ? clamp(Math.ceil(n / per), 1, max) : 0);
  return 3.4 + lines(asString(e?.name).length, 30, 3) * 1.3 + lines(asString(e?.summary).length, 40, 6) * 1.36;
};

interface Row { h: number; gapBefore: number; item?: Entity; head?: { type: CollectionKey; count?: number; act?: string } }

/**
 * The chosen entry in the middle; what it touches in columns to the left and right, one block per
 * collection; each further step one column further out, on the side it was reached from.
 */
export function arrangeAround(focus: string, found: Map<string, Reached>, web: Web, index: BadgerIndex, rank: Map<string, number>, story: StoryFocus): { spots: Spot[]; headings: Heading[] } {
  const fh = focusHeight(web.nodes.get(focus));
  const spots: Spot[] = [{ id: focus, hop: 0, rich: true, x: -FOCUS_W / 2, y: -fh / 2, w: FOCUS_W, h: fh }];
  const headings: Heading[] = [];
  const byHop: Entity[][] = [];
  for (const [id, r] of found) { const e = web.nodes.get(id); if (r.hop && e) (byHop[r.hop] ??= []).push(e); }

  const side = new Map<string, -1 | 1>();
  const middle = new Map<string, number>([[focus, 0]]);
  const edge = { [-1]: FOCUS_W / 2, 1: FOCUS_W / 2 } as Record<-1 | 1, number>;

  const rowsOf = (list: Entity[], rich: boolean, nearParent: boolean): Row[] => {
    const parentY = (e: Entity) => middle.get(found.get(e.id)?.parent ?? '') ?? 0;
    const groups = groupByType(list, rank, story).map((g) => ({ ...g, y: g.items.reduce((n, e) => n + parentY(e), 0) / g.items.length }));
    // Further out, keep blocks and entries level with what they hang from so lines cross less. Beats always stay in telling order.
    if (nearParent) {
      groups.sort((a, b) => a.y - b.y);
      for (const g of groups) if (g.type !== 'beats' && g.type !== 'acts') g.items.sort((a, b) => parentY(a) - parentY(b));
    }
    return groups.flatMap((g, n) => {
      const rows: Row[] = [{ h: HEAD_H, gapBefore: n ? GROUP_GAP : 0, head: { type: g.type, count: g.items.length } }];
      let act: string | undefined;
      for (const item of g.items) {
        if (g.type === 'beats') {
          const cur = actOfBeat(item, index);
          if (cur !== act && (cur || act)) rows.push({ h: ACT_H, gapBefore: act === undefined ? 0 : GAP / 2, head: { type: 'beats', act: cur } });
          act = cur;
        }
        rows.push({ h: rich ? RICH_H : PLAIN_H, gapBefore: GAP, item });
      }
      return rows;
    });
  };

  const place = (rows: Row[], s: -1 | 1, hop: number, rich: boolean, gap: number, tallest: number) => {
    if (!rows.length) return;
    const total = rows.reduce((n, r) => n + r.h + r.gapBefore, 0);
    const target = total / Math.ceil(total / tallest) + RICH_H;
    const columns: Row[][] = [[]];
    let used = 0;
    let lastHead: Row['head'];
    for (const [i, r] of rows.entries()) {
      // A heading never stays behind alone at the foot of a column.
      const need = r.h + r.gapBefore + (r.head ? rows[i + 1]?.h ?? 0 : 0);
      if (used && used + need > target) {
        const col: Row[] = [];
        used = 0;
        if (!r.head && lastHead) { col.push({ h: lastHead.act === undefined ? HEAD_H : ACT_H, gapBefore: 0, head: { ...lastHead, count: undefined } }); used = HEAD_H; }
        columns.push(col);
      }
      if (r.head) lastHead = r.head;
      columns[columns.length - 1].push(r);
      used += r.h + r.gapBefore;
    }
    for (const [n, col] of columns.entries()) {
      const near = edge[s] + (n ? (hop === 1 ? gap : 1.5) : gap);
      const x = s === 1 ? near : -near - SPOT_W;
      let y = -col.reduce((sum, r, i) => sum + r.h + (i ? r.gapBefore : 0), 0) / 2;
      for (const [i, r] of col.entries()) {
        if (i) y += r.gapBefore;
        if (r.head) headings.push({ key: `${hop}:${s}:${n}:${i}`, x, y, w: SPOT_W, ...r.head });
        else if (r.item) {
          spots.push({ id: r.item.id, hop, rich, x, y, w: SPOT_W, h: r.h });
          middle.set(r.item.id, y + r.h / 2);
        }
        y += r.h;
      }
      edge[s] = near + SPOT_W;
    }
  };

  for (const [hop, list] of byHop.entries()) {
    if (!list?.length) continue;
    const rich = hop === 1 && list.length <= 18;
    if (hop === 1) {
      const height = { [-1]: 0, 1: 0 } as Record<-1 | 1, number>;
      const groups = groupByType(list, rank, story);
      const only = groups.length === 1 && groups[0].items.length > 6;
      if (only) groups[0].items.forEach((e, i) => side.set(e.id, i < groups[0].items.length / 2 ? -1 : 1));
      else for (const g of [...groups].sort((a, b) => b.items.length - a.items.length)) {
        const s = height[-1] < height[1] ? -1 : 1;
        height[s] += HEAD_H + GROUP_GAP + g.items.length * ((rich ? RICH_H : PLAIN_H) + GAP);
        for (const e of g.items) side.set(e.id, s);
      }
    } else for (const e of list) side.set(e.id, side.get(found.get(e.id)?.parent ?? '') ?? 1);
    for (const s of [-1, 1] as const) place(rowsOf(list.filter((e) => side.get(e.id) === s), rich, hop > 1), s, hop, rich, hop === 1 ? 10.5 : 8, 68);
  }
  return { spots, headings };
}

// ───────────────────────── everything at once ─────────────────────────

export interface Region extends Box { key: string; type: CollectionKey; count: number; acts: { key: string; name: string; x: number; y: number }[] }

export const DOT_W = 11;
export const DOT_H = 1.75;
const DOT_GAP_X = 0.5;
const DOT_GAP_Y = 0.375;
const PAD = 0.875;
const TITLE_H = 2.25;
const REGION_GAP = 2.25;

/** Every entry as a small pill in a labelled region per collection. The beats run along the top, act by act. */
export function arrangeAll(list: Entity[], index: BadgerIndex, rank: Map<string, number>, story: StoryFocus): { places: Map<string, Box>; regions: Region[] } {
  const places = new Map<string, Box>();
  const regions: Region[] = [];
  const perColumn = clamp(Math.ceil(Math.sqrt(list.length) * 0.75), 5, 18);
  const fill = (items: Entity[], x: number, y: number) => {
    items.forEach((e, i) => places.set(e.id, {
      x: x + Math.floor(i / perColumn) * (DOT_W + DOT_GAP_X), y: y + (i % perColumn) * (DOT_H + DOT_GAP_Y), w: DOT_W, h: DOT_H,
    }));
    const cols = Math.ceil(items.length / perColumn);
    return { w: cols * DOT_W + (cols - 1) * DOT_GAP_X, h: Math.min(items.length, perColumn) * (DOT_H + DOT_GAP_Y) - DOT_GAP_Y };
  };

  const groups = groupByType(list, rank, story);
  let top = 0;
  let widest = 0;
  const beats = groups.find((g) => g.type === 'beats');
  if (beats) {
    const acts = new Map<string, Entity[]>();
    for (const b of beats.items) { const a = actOfBeat(b, index); const l = acts.get(a); if (l) l.push(b); else acts.set(a, [b]); }
    const ordered = [...acts].sort(([a], [b]) => (a ? asNumber(index.byId.get(a)?.order) ?? 1e8 : 1e9) - (b ? asNumber(index.byId.get(b)?.order) ?? 1e8 : 1e9));
    const named = ordered.some(([a]) => a);
    const region: Region = { key: 'beats', type: 'beats', count: beats.items.length, x: 0, y: 0, w: 0, h: 0, acts: [] };
    let x = PAD;
    let tall = 0;
    const y = TITLE_H + (named ? 1.5 : 0);
    for (const [act, items] of ordered) {
      if (named) region.acts.push({ key: act || '-', name: act ? asString(index.byId.get(act)?.name) || act : 'No act', x, y: TITLE_H });
      const size = fill(items, x, y);
      x += size.w + 1.5;
      tall = Math.max(tall, size.h);
    }
    region.w = x - 1.5 + PAD;
    region.h = y + tall + PAD;
    regions.push(region);
    top = region.h + REGION_GAP;
    widest = region.w;
  }

  const target = Math.max(widest, Math.sqrt(list.length * (DOT_W + 2) * (DOT_H + 1.6) * 3.2), 40);
  let x = 0;
  let shelf = 0;
  for (const g of groups) {
    if (g.type === 'beats') continue;
    const cols = Math.ceil(g.items.length / perColumn);
    const w = cols * DOT_W + (cols - 1) * DOT_GAP_X + 2 * PAD;
    if (x && x + w > target) { x = 0; top += shelf + REGION_GAP; shelf = 0; }
    const size = fill(g.items, x + PAD, top + TITLE_H);
    const h = TITLE_H + size.h + PAD;
    regions.push({ key: g.type, type: g.type, count: g.items.length, x, y: top, w, h, acts: [] });
    shelf = Math.max(shelf, h);
    x += w + REGION_GAP;
  }
  return { places, regions };
}

export const typeName = (type: CollectionKey, n = 2): string => (n === 1 ? COLLECTION_BY_KEY[type].singular : COLLECTION_BY_KEY[type].plural);
