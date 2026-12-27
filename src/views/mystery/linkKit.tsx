// Drawing lines by dragging, shared by the mystery board and the puzzle chart: measured nodes,
// whole-card connection handles, the line being drawn, point popovers and the filter menu.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { getBezierPath, getViewportForBounds, Handle, Position, useReactFlow, useStoreApi } from '@xyflow/react';
import type { ConnectionLineComponentProps, NodeChange, OnConnectEnd } from '@xyflow/react';
import type { Hue } from '../../../shared/types.ts';
import { Badge, Button, Chip, Icon, Menu, Popover } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { remPx } from '../../lib/util.ts';
import './linkKit.css';

// ───────────────────────── sizes ─────────────────────────

export type Sizes = ReadonlyMap<string, { width: number; height: number }>;
const NO_SIZES: Sizes = new Map();

/**
 * The size of every node as the browser drew it, in px. Handing it back to React Flow as `measured`
 * keeps nodes from blinking when the node list is rebuilt, and lets layouts use real heights.
 */
export function useMeasured(): [Sizes, (changes: NodeChange[]) => void] {
  const [sizes, setSizes] = useState<Sizes>(NO_SIZES);
  const onNodesChange = useCallback((changes: NodeChange[]) => {
    setSizes((prev) => {
      let next: Map<string, { width: number; height: number }> | undefined;
      for (const c of changes) {
        if (c.type !== 'dimensions' || !c.dimensions) continue;
        const old = prev.get(c.id);
        if (old && old.width === c.dimensions.width && old.height === c.dimensions.height) continue;
        next ??= new Map(prev);
        next.set(c.id, c.dimensions);
      }
      return next ?? prev;
    });
  }, []);
  return [sizes, onNodesChange];
}

// ───────────────────────── drawing lines ─────────────────────────

/**
 * Handles that cover the whole card, so a line can be dragged from anywhere on one card to anywhere on another.
 * Controls inside the card need the class `lnk-live` to stay clickable. Put this last inside the node.
 */
export function LinkHandles({ from, to }: { from: boolean; to: boolean }) {
  return (
    <>
      <Handle id="in" type="target" position={Position.Left} className="lnk-cover" isConnectable={to} isConnectableStart={false} />
      <Handle id="out" type="source" position={Position.Right} className="lnk-cover is-from" isConnectable={from} isConnectableEnd={false} />
      <Handle id="side" type="source" position={Position.Left} className="cv-handle" isConnectable={false} />
      {from && <span className="lnk-knob" aria-hidden />}
    </>
  );
}

/** The line under the pointer: leaves the card's right edge, lands on the other card's left edge. */
export function LinkLine({ fromNode, toNode, toX, toY, connectionStatus }: ConnectionLineComponentProps) {
  const size = fromNode.measured;
  const at = fromNode.internals.positionAbsolute;
  const land = connectionStatus === 'valid' && toNode && toNode.id !== fromNode.id ? toNode : null;
  const [path] = getBezierPath({
    sourceX: at.x + (size.width ?? 0),
    sourceY: at.y + (size.height ?? 0) / 2,
    sourcePosition: Position.Right,
    targetX: land ? land.internals.positionAbsolute.x : toX,
    targetY: land ? land.internals.positionAbsolute.y + (land.measured.height ?? 0) / 2 : toY,
    targetPosition: Position.Left,
  });
  return <path d={path} className="lnk-drawing" />;
}

export interface Drop { from: string; to: string; anchor: Anchor }

/** What was joined to what, and where on screen the pointer was let go. Null when the drop was not on a card that accepts it. */
export function readDrop(event: MouseEvent | TouchEvent, state: Parameters<OnConnectEnd>[1]): Drop | null {
  if (!state.isValid || !state.fromNode || !state.toNode || state.fromNode.id === state.toNode.id) return null;
  const p = 'changedTouches' in event ? event.changedTouches[0] : event;
  return { from: state.fromNode.id, to: state.toNode.id, anchor: pointAnchor(p?.clientX ?? 0, p?.clientY ?? 0) };
}

export function pointAnchor(x: number, y: number): Anchor {
  const rect = { left: x, right: x, top: y, bottom: y, width: 0, height: 0 };
  return { getBoundingClientRect: () => rect };
}

// ───────────────────────── popover at a point ─────────────────────────

export interface PointAsk { anchor: Anchor; title: ReactNode; choices: { label: string; icon: string; danger?: boolean; run: () => void }[] }

/** A small question where the pointer is: remove this line? which kind of line? */
export function PointPopover({ ask, onClose }: { ask: PointAsk | null; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { if (ask) first.current?.focus({ preventScroll: true }); }, [ask]);
  if (!ask) return null;
  return (
    <Popover open onClose={onClose} anchor={ask.anchor} label="Line" width="17rem">
      <div className="lnk-ask">
        <div className="meta">{ask.title}</div>
        <div className="row wrap gap-1">
          {ask.choices.map((c, i) => (
            <Button key={c.label} ref={i === 0 ? first : undefined} size="sm" variant={c.danger ? 'danger' : 'soft'} icon={c.icon} onClick={() => { onClose(); c.run(); }}>{c.label}</Button>
          ))}
        </div>
      </div>
    </Popover>
  );
}

// ───────────────────────── moving to a node ─────────────────────────

/** Cards are still easy to read at this size. */
const READABLE = 0.85;
/** Long enough for the cards to be measured and for the canvas's own first fit to have run. */
const SETTLE_MS = 130;

export interface Box { x: number; y: number; w: number; h: number }

/**
 * Frames the canvas when it opens and whenever `fitKey` changes: everything, if that leaves the text readable,
 * otherwise a readable part starting at the top left. Goes inside BadgerCanvas, in place of its own `fitKey`.
 * `beside` are places outside the cards that have to be in the frame too, such as a line that bows out past them (px).
 */
export function FirstView({ fitKey, beside }: { fitKey: string; beside?: Box[] }) {
  const flow = useReactFlow();
  const api = useStoreApi();
  const [ready, setReady] = useState(false);
  const first = useRef(true);
  const more = useRef(beside);
  more.current = beside;
  useEffect(() => {
    const t = window.setTimeout(() => {
      const cards = flow.getNodes().map((n): Box => ({ x: n.position.x, y: n.position.y, w: n.measured?.width ?? n.width ?? 0, h: n.measured?.height ?? n.height ?? 0 }));
      const boxes = cards.length ? [...cards, ...(more.current ?? [])] : cards;
      const { width, height } = api.getState();
      if (boxes.length && width && height) {
        const [left, right] = [Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x + b.w))];
        const [top, bottom] = [Math.min(...boxes.map((b) => b.y)), Math.max(...boxes.map((b) => b.y + b.h))];
        const pad = 2 * remPx();
        const all = getViewportForBounds({ x: left, y: top, width: right - left, height: bottom - top }, width, height, 0.15, 1, `${pad}px`);
        let view = all;
        if (all.zoom < READABLE) {
          const wide = (right - left) * READABLE > width - 2 * pad;
          const tall = (bottom - top) * READABLE > height - 2 * pad;
          const x = wide ? pad - left * READABLE : (width - (left + right) * READABLE) / 2;
          // The highest card among those in view across, so that the corner is never empty.
          const across = boxes.filter((b) => b.x * READABLE + x < width - pad);
          const y = tall ? pad - Math.min(...across.map((b) => b.y)) * READABLE : (height - (top + bottom) * READABLE) / 2;
          view = { x, y, zoom: READABLE };
        }
        void flow.setViewport(view, { duration: first.current ? 0 : 250 });
      }
      first.current = false;
      setReady(true);
    }, SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [fitKey, flow, api]);
  return ready ? null : <span className="lnk-framing" hidden />;
}

/** Brings a node into the middle of the canvas whenever `at` changes (after creating something). Goes inside BadgerCanvas. */
export function CenterOn({ id, at }: { id: string | null; at: number }) {
  const flow = useReactFlow();
  useEffect(() => {
    if (!id || Date.now() - at > 3000) return;   // only just after it was made, not on coming back to the tab
    const t = window.setTimeout(() => {
      const n = flow.getInternalNode(id);
      if (!n) return;
      const { x, y } = n.internals.positionAbsolute;
      void flow.setCenter(x + (n.measured.width ?? 0) / 2, y + (n.measured.height ?? 0) / 2, { zoom: Math.max(0.7, flow.getZoom()), duration: 250 });
    }, 200);
    return () => window.clearTimeout(t);
  }, [id, at, flow]);
  return null;
}

// ───────────────────────── small controls ─────────────────────────

export interface FilterOption { value: string; label: string; hue?: Hue }

/** Tick any number of values. */
export function FilterMenu({ label, options, value, onChange }: { label: string; options: FilterOption[]; value: string[]; onChange: (value: string[]) => void }) {
  if (!options.length) return null;
  return (
    <Menu
      label={`Filter by ${label.toLowerCase()}`}
      items={[
        ...options.map((o) => ({
          label: <Chip hue={o.hue ?? 'slate'}>{o.label}</Chip>, checked: value.includes(o.value), keepOpen: true,
          onSelect: () => onChange(value.includes(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value]),
        })),
        ...(value.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => onChange([]) }] : []),
      ]}
      trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>{label}{value.length > 0 && <> <Badge solid>{value.length}</Badge></>}</Button>}
    />
  );
}

/** What needs a look, in words, where it applies. */
export function Warnings({ reasons }: { reasons: string[] }) {
  if (!reasons.length) return null;
  return (
    <span className="lnk-warns">
      {reasons.map((r) => <span key={r} className="lnk-warn"><Icon name="TriangleAlert" size="sm" /><span>{r}</span></span>)}
    </span>
  );
}
