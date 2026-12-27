// The places as a picture: a place that holds others is a box around them, and lines are the ways between them.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { BaseEdge, ConnectionMode, ControlButton, Controls, EdgeLabelRenderer, Handle, Position, useReactFlow, useStoreApi } from '@xyflow/react';
import type { Edge, EdgeMouseHandler, EdgeProps, EdgeTypes, Node, NodeChange, NodeMouseHandler, NodeProps, NodeTypes, OnConnectEnd } from '@xyflow/react';
import { optionLabel } from '../../../shared/options.ts';
import { ARROW, layoutGraph, BadgerCanvas, useRemPx } from '../../canvas/index.ts';
import { coverOf, EntityArt, quickCreate, ReviewDot, useFlash } from '../../entity/index.ts';
import { useBadger, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Chip, Icon, IconButton, Popover } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { HEAD as BOX_HEAD, layoutPlaces } from './mapLayout.ts';
import { BUILD, KIND } from './PlaceBody.tsx';
import { PlaceCounts } from './PlaceTree.tsx';
import { NOTHING, pairKey } from './places.ts';
import type { Contents, PlaceTree, WayPair } from './places.ts';
import { labelSize, pathOf, routeWays } from './wayRoutes.ts';
import { addWay, WayRows } from './Ways.tsx';

type PlaceData = { id: string; inside: number; on: boolean; dim: boolean; faded: boolean; contents: Contents } & Record<string, unknown>;
type PlaceNodeType = Node<PlaceData, 'place'>;
type WayData = { label: string; path: string; x: number; y: number; on: boolean; dim: boolean; onOpen: (key: string, anchor: Anchor) => void } & Record<string, unknown>;
type WayEdgeType = Edge<WayData, 'way'>;

const stop = (e: SyntheticEvent) => e.stopPropagation();

const PlaceNode = memo(function PlaceNode({ data }: NodeProps<PlaceNodeType>) {
  const { id, inside, on, dim, faded, contents } = data;
  const entity = useEntity(id);
  const flash = useFlash(id);
  const kind = optionLabel(KIND, entity?.kind);
  const build = BUILD.options?.find((o) => o.value === entity?.buildStatus);
  const marked = useBadger((s) => !!s.review[id]);
  const name = asString(entity?.name) || id;
  const cut = marked ? name.lastIndexOf(' ') + 1 : name.length;
  return (
    <div className={cx('cv-node map-node', inside > 0 && 'is-box', on && 'is-selected', dim ? 'is-dim' : faded && 'is-unfocused', flash && 'flash')} data-hue="mint">
      <Handle type="target" position={Position.Left} className="cv-handle is-live" isConnectable />
      <div className="map-node-in">
        <div className="cv-node-head">
          {/* A picture opens large when clicked, so that click must not pick the place as well. */}
          <span className="map-node-art" onClick={coverOf(entity) ? stop : undefined}><EntityArt id={id} shape="wide" fixed /></span>
          {/* The dot for a change not reviewed yet is tied to the last word of the name, so it follows the text on whichever line that ends. */}
          <span className={cx('cv-node-name', inside ? 'clamp-2' : 'clamp-3')}>
            {name.slice(0, cut)}
            {marked && <span className="map-node-last">{name.slice(cut)}<ReviewDot id={id} small /></span>}
          </span>
          <IconButton icon="Plus" size="sm" label="Add a place inside" className="map-node-add nodrag nopan" onClick={(e) => { e.stopPropagation(); void quickCreate('locations', { parent: id }); }} />
        </div>
        {(kind || build || inside > 0) && (
          <div className="map-node-kind meta">
            {kind && <span>{kind}</span>}
            {inside > 0 && <span>{inside} inside</span>}
            {build && <Chip hue={build.hue}>{build.label}</Chip>}
          </div>
        )}
        <PlaceCounts id={id} contents={contents} />
      </div>
      <Handle type="source" position={Position.Right} className="cv-handle is-live" isConnectable />
    </div>
  );
});

/** A popover anchor that stays where it was opened. */
const still = (r: { top: number; left: number; right: number; bottom: number; width: number; height: number }): Anchor => {
  const { top, left, right, bottom, width, height } = r;
  return { getBoundingClientRect: () => ({ top, left, right, bottom, width, height }) };
};
const point = (x: number, y: number): Anchor => still({ top: y, left: x, right: x, bottom: y, width: 0, height: 0 });
const pointer = (e: MouseEvent | TouchEvent): { x: number; y: number } => {
  const p = 'changedTouches' in e ? e.changedTouches[0] : e;
  return { x: p?.clientX ?? 0, y: p?.clientY ?? 0 };
};

const WayEdge = memo(function WayEdge({ id, data, markerStart, markerEnd }: EdgeProps<WayEdgeType>) {
  if (!data) return null;
  const { label, path, x, y, on, dim, onOpen } = data;
  return (
    <>
      <BaseEdge path={path} markerStart={markerStart} markerEnd={markerEnd} interactionWidth={22} className={cx('cv-edge', on && 'is-selected', dim && 'is-dim')} />
      <EdgeLabelRenderer>
        <button type="button" className={cx('cv-edge-label map-way-label nodrag nopan', on && 'is-selected', dim && 'is-dim')} title={label} aria-label={`Edit this way: ${label}`}
          style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
          onClick={(e) => { e.stopPropagation(); onOpen(id, still(e.currentTarget.getBoundingClientRect())); }}>
          {label}
        </button>
      </EdgeLabelRenderer>
    </>
  );
});

/** What is written on a line. */
const wordsFor = (w: WayPair): string => [...new Set(w.ways.map((x) => x.via).filter(Boolean))].join(' / ') || 'connects to';

/**
 * The picked place opens under the picture and takes room from it. Whenever the picture has changed size, it
 * moves up just far enough for the whole card of that place to stand above the dock. A box around other places
 * can be taller than the picture: of such a box the head is kept in view.
 */
function KeepAboveDock({ id }: { id: string | undefined }) {
  const flow = useReactFlow();
  const store = useStoreApi();
  const rem = useRemPx();
  useEffect(() => {
    if (!id) return;
    let timer = 0;
    let watch: ResizeObserver | undefined;
    const look = () => {
      const pane = store.getState().domNode;
      const card = pane?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      if (!pane || !card) return;
      // What shows of the canvas: it keeps a least height, so on a low window part of it lies behind the dock.
      const p = pane.getBoundingClientRect();
      const shown = Math.min(p.bottom, (pane.closest('.map-main') ?? pane).getBoundingClientRect().bottom);
      const c = card.getBoundingClientRect();
      const v = flow.getViewport();
      const bottom = c.height <= shown - p.top - 2 * rem ? c.bottom : Math.min(c.bottom, c.top + BOX_HEAD * rem * v.zoom);
      // Up until the bottom is clear, but never so far that the top leaves the picture.
      const dy = Math.max(shown - rem - bottom, Math.min(0, p.top + rem - c.top));
      if (dy < -0.5) void flow.setViewport({ x: v.x, y: v.y + dy, zoom: v.zoom }, { duration: 200 });
    };
    // The dock slides open over several frames: look once the size has stopped changing.
    const soon = () => { window.clearTimeout(timer); timer = window.setTimeout(look, 90); };
    // The canvas knows its own element only after it has been drawn.
    const start = window.setTimeout(() => {
      const pane = store.getState().domNode;
      if (!pane) return;
      watch = new ResizeObserver(soon);
      watch.observe(pane);
      soon();
    }, 0);
    return () => { window.clearTimeout(start); window.clearTimeout(timer); watch?.disconnect(); };
  }, [id, rem, flow, store]);
  return null;
}

/** Body text is 14 px at full size. Below this zoom it would be drawn smaller than 11 px. */
const READABLE = 0.8;

interface Bounds { x: number; y: number; width: number; height: number }

/**
 * The camera for a narrow pane. The whole map is shown only as far as it stays readable: what fits is centred,
 * and what does not starts at its top left, with the rest reached by dragging. Zooming out by hand is still possible.
 */
function ReadableCamera({ bounds, fitKey }: { bounds: Bounds; fitKey: string }) {
  const flow = useReactFlow();
  const store = useStoreApi();
  const rem = useRemPx();
  const latest = useRef(bounds);
  latest.current = bounds;
  const first = useRef(true);
  const fit = useCallback((duration: number) => {
    const pane = store.getState().domNode;
    const b = latest.current;
    if (!pane || !(b.width > 0) || !(b.height > 0)) return;
    const { width, height } = pane.getBoundingClientRect();
    const pad = 1.5 * rem;
    const zoom = Math.min(1, Math.max(READABLE, Math.min((width - 2 * pad) / b.width, (height - 2 * pad) / b.height)));
    const at = (room: number, start: number, length: number) => (length * zoom <= room - 2 * pad ? (room - length * zoom) / 2 : pad) - start * zoom;
    void flow.setViewport({ x: at(width, b.x, b.width), y: at(height, b.y, b.height), zoom }, { duration });
  }, [flow, store, rem]);
  useEffect(() => {
    const timer = window.setTimeout(() => { fit(first.current ? 0 : 250); first.current = false; }, 80);
    return () => window.clearTimeout(timer);
  }, [fitKey, fit]);
  return (
    <Controls showInteractive={false} showFitView={false} position="bottom-left">
      <ControlButton onClick={() => fit(250)} title="Fit the map" aria-label="Fit the map"><Icon name="Maximize2" size="sm" /></ControlButton>
    </Controls>
  );
}

const NODE_TYPES: NodeTypes = { place: PlaceNode };
const EDGE_TYPES: EdgeTypes = { way: WayEdge };

export function PlacesDiagram({ tree, contents, ways, dim, focusRank, selected, onSelect, beside, stack }: {
  tree: PlaceTree; contents: Map<string, Contents>; ways: WayPair[]; dim: Set<string>;
  /** 2 = neither the place nor anything inside it has to do with the story focus. */
  focusRank: (id: string) => number; selected: string | undefined; onSelect: (id: string) => void;
  /** In a pane beside the list: the map is never fitted smaller than can be read. */
  beside?: boolean;
  /** The pane is taller than wide: places go under each other instead of side by side. */
  stack?: boolean;
}) {
  const rem = useRemPx();
  const [editing, setEditing] = useState<{ key: string; anchor: Anchor; fresh: boolean } | null>(null);
  /** How tall each card of a place that holds nothing turned out to be, in rem. The cards are as tall as what is on them. */
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(new Map());
  const lines = useMemo(() => ways.map((w) => { const label = wordsFor(w); return { key: w.key, a: w.a, b: w.b, label: labelSize(label) }; }), [ways]);
  // Places side by side stand far enough apart for the longest words between them. Under each other, the words fit across.
  const boxes = useMemo(() => {
    const rankGap = stack ? 4 : Math.max(8, ...lines.map((l) => l.label.w + 2.5));
    return layoutPlaces(
      tree, lines.map((l): [string, string] => [l.a, l.b]),
      (n, e) => layoutGraph(n, e, { direction: stack ? 'TB' : 'LR', nodeGap: 2.5, rankGap }),
      { heightOf: (id) => heights.get(id), stack },
    );
  }, [tree, lines, heights, stack]);
  const bounds = useMemo<Bounds>(() => {
    const top = [...boxes.values()].filter((b) => !b.parent);
    const [x, y] = [Math.min(...top.map((b) => b.x)), Math.min(...top.map((b) => b.y))];
    return { x: x * rem, y: y * rem, width: (Math.max(...top.map((b) => b.x + b.width)) - x) * rem, height: (Math.max(...top.map((b) => b.y + b.height)) - y) * rem };
  }, [boxes, rem]);
  // Finding the way round takes a moment on a large map, so it is only done again when something has moved.
  const picture = JSON.stringify([[...boxes], lines]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const routes = useMemo(() => routeWays(boxes, lines), [picture]);
  const openWay = useCallback((key: string, anchor: Anchor) => setEditing({ key, anchor, fresh: false }), []);

  const nodes = useMemo(() => [...boxes].map(([id, b]): PlaceNodeType => {
    const width = b.width * rem;
    const height = b.height * rem;
    // A box is as large as what it holds. A card on its own is as tall as what is on it, which the canvas reports once it is drawn.
    const size = b.holds ? { width, height, measured: { width, height } } : { width, measured: heights.has(id) ? { width, height } : undefined };
    return {
      id, type: 'place', position: { x: b.x * rem, y: b.y * rem }, ...(b.parent ? { parentId: b.parent } : {}), ...size,
      data: { id, inside: tree.kids.get(id)?.length ?? 0, on: id === selected, dim: dim.has(id), faded: focusRank(id) === 2, contents: contents.get(id) ?? NOTHING },
    };
  }), [boxes, tree, rem, selected, dim, focusRank, contents, heights]);

  const onNodesChange = useCallback((changes: NodeChange<PlaceNodeType>[]) => {
    const seen = changes.flatMap((c) => (c.type === 'dimensions' && c.dimensions && !tree.kids.has(c.id) ? [[c.id, Math.ceil((c.dimensions.height / rem) * 16) / 16] as const] : []));
    if (seen.length) setHeights((before) => (seen.every(([id, h]) => before.get(id) === h) ? before : new Map([...before, ...seen])));
  }, [tree, rem]);

  const editingKey = editing?.key;
  const edges = useMemo(() => ways.flatMap((w): WayEdgeType[] => {
    const route = routes.get(w.key);
    if (!route) return [];
    return [{
      id: w.key, type: 'way', source: w.a, target: w.b,
      ...(w.ways.some((x) => x.from === w.a) ? { markerEnd: ARROW } : {}), ...(w.ways.some((x) => x.from === w.b) ? { markerStart: ARROW } : {}),
      data: { label: wordsFor(w), path: pathOf(route.points, rem), x: route.label.x * rem, y: route.label.y * rem, on: editingKey === w.key, dim: dim.has(w.a) || dim.has(w.b) || (focusRank(w.a) === 2 && focusRank(w.b) === 2), onOpen: openWay },
    }];
  }), [ways, routes, rem, dim, focusRank, editingKey, openWay]);

  const lastDrag = useRef(0);
  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    lastDrag.current = Date.now();
    const from = state.fromNode?.id;
    if (!from) return;
    const { x, y } = pointer(event);
    // Dropping anywhere on a place counts, not only on its handle.
    const under = document.elementFromPoint(x, y)?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
    const to = under ?? (state.isValid ? state.toNode?.id : undefined);
    if (!to || to === from) return;
    addWay(from, to);
    setEditing({ key: pairKey(from, to), anchor: point(x, y), fresh: true });
  }, []);
  const onNodeClick = useCallback<NodeMouseHandler<PlaceNodeType>>((_, node) => { if (Date.now() - lastDrag.current > 200) onSelect(node.id); }, [onSelect]);
  const onEdgeClick = useCallback<EdgeMouseHandler<WayEdgeType>>((e, edge) => openWay(edge.id, point(e.clientX, e.clientY)), [openWay]);

  const pair = editing ? ways.find((w) => w.key === editing.key) : undefined;
  const close = useCallback(() => setEditing(null), []);
  // Fitted again when places come or go, when the layout turns, and once the cards have their real height.
  const fitKey = `${nodes.length}:${stack ? 'down' : 'across'}:${heights.size ? 'measured' : 'guessed'}`;
  return (
    <>
      <BadgerCanvas<PlaceNodeType, WayEdgeType>
        key={rem} nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} edgeTypes={EDGE_TYPES} fitKey={fitKey} minimap={nodes.length > 12} ownCamera={beside}
        onNodesChange={onNodesChange} nodesDraggable={false} nodesConnectable nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
        connectOnClick={false} connectionMode={ConnectionMode.Loose} connectionRadius={24} onConnectEnd={onConnectEnd} onNodeClick={onNodeClick} onEdgeClick={onEdgeClick} openOnClick={false}
      >
        {beside ? <ReadableCamera bounds={bounds} fitKey={fitKey} /> : <KeepAboveDock id={selected} />}
      </BadgerCanvas>
      <Popover open={!!pair} anchor={editing?.anchor ?? null} onClose={close} width="30rem" label="Way between places">
        {pair && <div className="map-way-pop"><WayRows key={pair.key} pair={pair} autoFocus={editing?.fresh} onDone={close} /></div>}
      </Popover>
    </>
  );
}
