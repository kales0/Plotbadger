// Small helpers for canvases whose nodes are laid out by us rather than dragged around.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useReactFlow, useStoreApi } from '@xyflow/react';
import type { Node, NodeChange } from '@xyflow/react';
import { useGlobalPref } from '../../lib/prefs.ts';
import { ResizeHandle } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';

/**
 * Computed nodes for a controlled canvas. React Flow hides a node until it has been measured, so a fresh
 * node object would blink on every change; this hands the last measured size back to it.
 */
export function useMeasured<N extends Node>(computed: N[]): { nodes: N[]; onNodesChange: (changes: NodeChange<N>[]) => void } {
  const sizes = useRef(new Map<string, { width: number; height: number }>());
  const [version, setVersion] = useState(0);
  const nodes = useMemo(
    () => computed.map((n) => { const measured = sizes.current.get(n.id); return measured ? { ...n, measured } : n; }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` stands for the contents of `sizes`
    [computed, version],
  );
  const onNodesChange = useCallback((changes: NodeChange<N>[]) => {
    let changed = false;
    for (const c of changes) {
      if (c.type !== 'dimensions' || !c.dimensions) continue;
      const old = sizes.current.get(c.id);
      if (old && old.width === c.dimensions.width && old.height === c.dimensions.height) continue;
      sizes.current.set(c.id, c.dimensions);
      changed = true;
    }
    if (changed) setVersion((v) => v + 1);
  }, []);
  return { nodes, onNodesChange };
}

/** A popover anchor at a point on the screen. */
export function pointAnchor(event: MouseEvent | TouchEvent | { clientX: number; clientY: number }): Anchor {
  const p = 'changedTouches' in event ? event.changedTouches[0] : event;
  const { clientX: x, clientY: y } = p;
  return { getBoundingClientRect: () => ({ top: y, bottom: y, left: x, right: x, width: 0, height: 0 }) };
}

/** A line between two nodes joined on the same side: it bows outwards instead of running along their edges. */
export function bowed(x: number, y1: number, y2: number, side: 'left' | 'right', room: number): { path: string; midX: number; midY: number } {
  const out = (side === 'left' ? -1 : 1) * (room + Math.min(Math.abs(y2 - y1) * 0.12, room));
  return { path: `M${x},${y1} C${x + out},${y1} ${x + out},${y2} ${x},${y2}`, midX: x + out * 0.75, midY: (y1 + y2) / 2 };
}

/** Pans to a node when it is chosen and lies outside the visible part of the canvas. Place inside BadgerCanvas. */
export function KeepInView({ id }: { id: string | undefined }) {
  const flow = useReactFlow();
  const store = useStoreApi();
  useEffect(() => {
    if (!id) return;
    // After the automatic fit and the side panel have settled.
    const t = window.setTimeout(() => {
      const node = flow.getInternalNode(id);
      if (!node) return;
      const { transform: [tx, ty, zoom], width, height } = store.getState();
      const { x, y } = node.internals.positionAbsolute;
      const w = node.measured.width ?? 0;
      const h = node.measured.height ?? 0;
      const left = x * zoom + tx;
      const top = y * zoom + ty;
      if (left < 0 || top < 0 || left + w * zoom > width || top + h * zoom > height) void flow.setCenter(x + w / 2, y + h / 2, { zoom, duration: 250 });
    }, 380);
    return () => window.clearTimeout(t);
  }, [id, flow, store]);
  return null;
}

/** Main area with an optional panel on the right. Opening or closing the panel keeps the main area mounted. */
export function PanelSplit({ panel, children, prefKey, defaultWidth = 26 }: { panel: ReactNode; children: ReactNode; prefKey: string; defaultWidth?: number }) {
  const [width, setWidth] = useGlobalPref(`split.${prefKey}`, defaultWidth);
  return (
    <div className="ui-split">
      <div className="ui-split-main">{children}</div>
      {panel ? (
        <aside className="ui-split-panel" style={{ width: `${width}rem` }}>
          <ResizeHandle side="left" width={width} min={18} max={52} onResize={setWidth} onReset={() => setWidth(defaultWidth)} />
          <div className="ui-split-scroll">{panel}</div>
        </aside>
      ) : null}
    </div>
  );
}
