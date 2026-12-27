// Positions for the places diagram: a place that holds others is a box around them. Sizes in rem.

import type { PlaceTree } from './places.ts';

export interface Box { x: number; y: number; width: number; height: number; parent?: string; holds: boolean }
export type GraphLayout = (nodes: { id: string; width: number; height: number }[], edges: { source: string; target: string }[]) => Map<string, { x: number; y: number }>;

/** A place that holds nothing. Its height is a guess until the card has been measured. */
export const PLACE = { width: 16.5, height: 7 };
/** Room at the top of a box for its own picture, name and counts. Keep in step with .map-node.is-box in MapView.css. */
export const HEAD = 8.25;
const PAD = 1.5;
const GAP = 2;

export interface LayoutOptions {
  /** How tall the card of a place that holds nothing is, once measured. */
  heightOf?: (id: string) => number | undefined;
  /** For a pane that is taller than wide: places without a way between them go under each other sooner. */
  stack?: boolean;
}

/** Boxes in drawing order: a parent always comes before what it holds. x and y are relative to the parent. */
export function layoutPlaces(tree: PlaceTree, links: [string, string][], graph: GraphLayout, options: LayoutOptions = {}): Map<string, Box> {
  const boxes = new Map<string, Box>();
  const leaf = (id: string) => ({ width: PLACE.width, height: options.heightOf?.(id) ?? PLACE.height });

  const arrange = (ids: string[]): { width: number; height: number; at: Map<string, { x: number; y: number }> } => {
    const size = new Map(ids.map((id) => [id, measure(id)]));
    const mine = new Set(ids);
    const lift = (id: string): string | undefined => { let cur: string | undefined = id; while (cur && !mine.has(cur)) cur = tree.parent.get(cur); return cur; };
    const edges = links.flatMap(([a, b]) => { const s = lift(a), t = lift(b); return s && t && s !== t ? [{ source: s, target: t }] : []; });
    const joined = new Set(edges.flatMap((e) => [e.source, e.target]));
    const at = new Map<string, { x: number; y: number }>();
    let width = 0;
    let height = 0;

    const linked = ids.filter((id) => joined.has(id));
    if (linked.length) {
      const pos = graph(linked.map((id) => ({ id, ...size.get(id)! })), edges);
      const left = Math.min(...linked.map((id) => pos.get(id)!.x));
      const top = Math.min(...linked.map((id) => pos.get(id)!.y));
      for (const id of linked) {
        const p = { x: pos.get(id)!.x - left, y: pos.get(id)!.y - top };
        at.set(id, p);
        width = Math.max(width, p.x + size.get(id)!.width);
        height = Math.max(height, p.y + size.get(id)!.height);
      }
    }

    // Places without a way to their neighbours go in rows underneath.
    const loose = ids.filter((id) => !joined.has(id));
    const area = loose.reduce((n, id) => n + (size.get(id)!.width + GAP) * (size.get(id)!.height + GAP), 0);
    const limit = Math.max(width, Math.sqrt(area * (options.stack ? 0.5 : 1.8)), ...loose.map((id) => size.get(id)!.width));
    let x = 0;
    let y = linked.length ? height + GAP : 0;
    let tall = 0;
    for (const id of loose) {
      const s = size.get(id)!;
      if (x > 0 && x + s.width > limit + 0.01) { x = 0; y += tall + GAP; tall = 0; }
      at.set(id, { x, y });
      x += s.width + GAP;
      tall = Math.max(tall, s.height);
      width = Math.max(width, x - GAP);
      height = Math.max(height, y + tall);
    }
    return { width, height, at };
  };

  const inner = new Map<string, ReturnType<typeof arrange>>();
  function measure(id: string): { width: number; height: number } {
    const kids = tree.kids.get(id) ?? [];
    if (!kids.length) return leaf(id);
    const box = arrange(kids);
    inner.set(id, box);
    return { width: Math.max(PLACE.width + 2 * PAD, box.width + 2 * PAD), height: HEAD + box.height + PAD };
  }

  const place = (ids: string[], at: Map<string, { x: number; y: number }>, parent: string | undefined) => {
    for (const id of ids) {
      const box = inner.get(id);
      const p = at.get(id)!;
      const size = box ? { width: Math.max(PLACE.width + 2 * PAD, box.width + 2 * PAD), height: HEAD + box.height + PAD } : leaf(id);
      boxes.set(id, { x: parent ? p.x + PAD : p.x, y: parent ? p.y + HEAD : p.y, ...size, parent, holds: !!box });
      if (box) place(tree.kids.get(id)!, box.at, id);
    }
  };
  const top = arrange(tree.roots);
  place(tree.roots, top.at, undefined);
  return boxes;
}
