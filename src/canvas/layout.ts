// Automatic graph layout (dagre) for canvas views.
// Convention for every canvas in the app: positions and sizes are in REM, so a layout survives
// Ctrl +/- scaling. Multiply by the current rem size (useRemPx) when handing to React Flow.

import { graphlib, layout } from '@dagrejs/dagre';
import { useScale } from '../lib/scale.ts';
import { remPx } from '../lib/util.ts';

export interface LayoutNode { id: string; width: number; height: number }   // rem
export interface LayoutEdge { source: string; target: string }
export interface LayoutOptions {
  direction?: 'LR' | 'TB';   // default LR
  nodeGap?: number;          // rem between nodes in the same rank (default 2)
  rankGap?: number;          // rem between ranks (default 5)
}
export interface Point { x: number; y: number }

/** Top-left position (rem) for every node. Nodes not connected to anything are still placed. */
export function layoutGraph(nodes: LayoutNode[], edges: LayoutEdge[], opts: LayoutOptions = {}): Map<string, Point> {
  const g = new graphlib.Graph();
  g.setGraph({ rankdir: opts.direction ?? 'LR', nodesep: (opts.nodeGap ?? 2) * 16, ranksep: (opts.rankGap ?? 5) * 16, marginx: 16, marginy: 16 });
  g.setDefaultEdgeLabel(() => ({}));
  const known = new Set(nodes.map((n) => n.id));
  for (const n of nodes) g.setNode(n.id, { width: n.width * 16, height: n.height * 16 });
  for (const e of edges) if (known.has(e.source) && known.has(e.target) && e.source !== e.target) g.setEdge(e.source, e.target);
  layout(g);
  const out = new Map<string, Point>();
  for (const n of nodes) {
    const p = g.node(n.id);
    out.set(n.id, p ? { x: (p.x - (n.width * 16) / 2) / 16, y: (p.y - (n.height * 16) / 2) / 16 } : { x: 0, y: 0 });
  }
  return out;
}

/** Pixels per rem right now. Re-renders when the UI scale changes. */
export function useRemPx(): number {
  useScale();
  return remPx();
}

export const toPx = (p: Point, rem: number): Point => ({ x: p.x * rem, y: p.y * rem });
export const toRem = (p: Point, rem: number): Point => ({ x: Math.round((p.x / rem) * 100) / 100, y: Math.round((p.y / rem) * 100) / 100 });
