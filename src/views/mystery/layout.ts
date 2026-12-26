// Where everything sits on the mystery board (rem). Clues on the left, what they add up to next to them,
// secrets grouped by case, and the beats they come out in on the right, top to bottom in telling order.

import type { Point } from '../../canvas/index.ts';
import type { Mystery, Shown } from './model.ts';

export const WIDTH = { clue: 15, secret: 18, beat: 14 } as const;
const COLUMN_GAP = 7;
const GAP = 1.25;
const REGION = { side: 1.25, head: 3, foot: 1.25, gap: 2.25, empty: 3.5 };
const ACT_HEIGHT = 1.75;

export interface Region { key: string; caseId: string | null; x: number; y: number; width: number; height: number }
export interface Board {
  at: Map<string, Point>;
  regions: Region[];
  acts: { key: string; actId?: string; at: Point }[];
  captions: { key: string; text: string; at: Point; width: number }[];
}

/** An act and those of its beats that are on the board, in telling order. `id` is empty for beats without an act. */
export interface ActRow { id: string; beats: string[] }

interface Item { id: string; height: number; want?: number }

/** Tops for a column of cards in a fixed order, each as close as possible to where it wants to be, never overlapping. */
export function stackColumn(items: Item[], gap = GAP): Map<string, number> {
  interface Block { items: Item[]; offsets: number[]; height: number; pull: number; weight: number }
  const top = (b: Block): number => b.pull / b.weight;
  const blocks: Block[] = [];
  let lastWant = items.find((i) => i.want !== undefined)?.want ?? 0;
  for (const item of items) {
    const weight = item.want === undefined ? 0.001 : 1;
    lastWant = item.want ?? lastWant;
    let block: Block = { items: [item], offsets: [0], height: item.height, pull: lastWant * weight, weight };
    while (blocks.length) {
      const prev = blocks[blocks.length - 1];
      if (top(prev) + prev.height + gap <= top(block)) break;
      blocks.pop();
      const shift = prev.height + gap;
      block = {
        items: [...prev.items, ...block.items],
        offsets: [...prev.offsets, ...block.offsets.map((o) => o + shift)],
        height: shift + block.height,
        pull: prev.pull + block.pull - shift * block.weight,
        weight: prev.weight + block.weight,
      };
    }
    blocks.push(block);
  }
  const out = new Map<string, number>();
  for (const b of blocks) b.items.forEach((item, i) => out.set(item.id, top(b) + b.offsets[i]));
  return out;
}

const mean = (list: number[]): number | undefined => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : undefined);

export function layoutBoard(m: Mystery, shown: Shown, rows: ActRow[], regionIds: (string | null)[], heightOf: (id: string) => number): Board {
  const at = new Map<string, Point>();
  const centre = new Map<string, number>();
  const place = (id: string, x: number, y: number): void => { at.set(id, { x, y }); centre.set(id, y + heightOf(id) / 2); };

  const clues = [...shown.clues].map((id) => m.clues.get(id)!);
  const deepest = Math.max(0, ...clues.map((c) => c.level));
  const step = WIDTH.clue + COLUMN_GAP;
  const secretX = clues.length ? (deepest + 1) * step + REGION.side : REGION.side;

  // Secrets, region by region.
  const rankOf = (id: string): number => m.rank.get(m.secrets.get(id)!.out ?? '') ?? Infinity;
  const taken = new Set<string>();
  const regions: Region[] = [];
  let y = 0;
  for (const caseId of regionIds) {
    const inside = [...shown.secrets]
      .filter((id) => !taken.has(id) && (caseId ? m.secrets.get(id)!.cases.includes(caseId) : m.secrets.get(id)!.cases.length === 0))
      .sort((a, b) => { const x = rankOf(a); const z = rankOf(b); return x === z ? a.localeCompare(b) : x < z ? -1 : 1; });
    const top = y;
    y += REGION.head;
    for (const id of inside) { taken.add(id); place(id, secretX, y); y += heightOf(id) + GAP; }
    y = inside.length ? y - GAP + REGION.foot : y + REGION.empty;
    regions.push({ key: `region:${caseId ?? ''}`, caseId, x: secretX - REGION.side, y: top, width: WIDTH.secret + 2 * REGION.side, height: y - top });
    y += REGION.gap;
  }

  // Clues, from the column nearest the secrets outwards, each next to what it leads to.
  const leadsTo = new Map<string, string[]>();
  for (const c of clues) {
    leadsTo.set(c.id, [...(leadsTo.get(c.id) ?? []), ...c.pointsTo]);
    for (const f of c.from) leadsTo.set(f, [...(leadsTo.get(f) ?? []), c.id]);
  }
  for (let level = deepest; level >= 0; level--) {
    const column = clues.filter((c) => c.level === level).map((c) => {
      const target = mean((leadsTo.get(c.id) ?? []).map((id) => centre.get(id)).filter((v): v is number => v !== undefined));
      return { id: c.id, height: heightOf(c.id), want: target === undefined ? undefined : target - heightOf(c.id) / 2 };
    });
    column.sort((a, b) => (a.want ?? Infinity) === (b.want ?? Infinity) ? a.id.localeCompare(b.id) : (a.want ?? Infinity) - (b.want ?? Infinity));
    for (const [id, top] of stackColumn(column)) place(id, level * step, top);
  }

  // Beats keep their telling order; each act is announced above its first beat.
  const beatX = secretX + WIDTH.secret + REGION.side + COLUMN_GAP;
  const column: Item[] = [];
  const actRows: { key: string; actId: string }[] = [];
  for (const row of rows) {
    const items = row.beats.map((id): Item => {
      const target = mean([...shown.secrets].filter((s) => m.secrets.get(s)!.outs.includes(id)).map((s) => centre.get(s)!).filter((v) => v !== undefined));
      return { id, height: heightOf(id), want: target === undefined ? undefined : target - heightOf(id) / 2 };
    });
    const key = `act:${row.id}:${actRows.length}`;
    actRows.push({ key, actId: row.id });
    column.push({ id: key, height: ACT_HEIGHT, want: items[0]?.want === undefined ? undefined : items[0].want - ACT_HEIGHT }, ...items);
  }
  const tops = stackColumn(column, 0.875);
  for (const id of rows.flatMap((r) => r.beats)) place(id, beatX, tops.get(id)!);
  const acts = actRows.map((r) => ({ key: r.key, actId: r.actId || undefined, at: { x: beatX, y: tops.get(r.key)! } }));

  const highest = Math.min(0, ...[...at.values()].map((p) => p.y), ...acts.map((a) => a.at.y));
  const caption = (key: string, text: string, x: number, width: number) => ({ key: `caption:${key}`, text, at: { x, y: highest - 3 }, width });
  const captions = [
    ...(clues.some((c) => c.level === 0) ? [caption('clues', 'Clues', 0, WIDTH.clue)] : []),
    ...(deepest > 0 ? [caption('deductions', 'Deductions', step, deepest * step - COLUMN_GAP)] : []),
    caption('secrets', 'Secrets', secretX, WIDTH.secret),
    ...(rows.length ? [caption('beats', 'Comes out in', beatX, WIDTH.beat)] : []),
  ];
  return { at, regions, acts, captions };
}
