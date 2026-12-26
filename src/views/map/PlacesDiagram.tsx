// The places as a picture: a place that holds others is a box around them, and lines are the ways between them.

import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { BaseEdge, ConnectionMode, EdgeLabelRenderer, Handle, Position } from '@xyflow/react';
import type { Edge, EdgeMouseHandler, EdgeProps, EdgeTypes, Node, NodeMouseHandler, NodeProps, NodeTypes, OnConnectEnd } from '@xyflow/react';
import { optionLabel } from '../../../shared/options.ts';
import { ARROW, layoutGraph, BadgerCanvas, useRemPx } from '../../canvas/index.ts';
import { quickCreate, ReviewDot, useFlash } from '../../entity/index.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Chip, Icon, IconButton, Popover } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { layoutPlaces } from './mapLayout.ts';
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

const PlaceNode = memo(function PlaceNode({ data }: NodeProps<PlaceNodeType>) {
  const { id, inside, on, dim, faded, contents } = data;
  const entity = useEntity(id);
  const flash = useFlash(id);
  const kind = optionLabel(KIND, entity?.kind);
  const build = BUILD.options?.find((o) => o.value === entity?.buildStatus);
  const start = entity?.openFromStart === true;
  return (
    <div className={cx('cv-node map-node', inside > 0 && 'is-box', on && 'is-selected', dim ? 'is-dim' : faded && 'is-unfocused', flash && 'flash')} data-hue="mint">
      <Handle type="target" position={Position.Left} className="cv-handle is-live" isConnectable />
      <div className="map-node-in">
        <div className="cv-node-head">
          <span className="cv-node-icon"><Icon name="MapPin" size="sm" /></span>
          <span className={cx('cv-node-name', inside ? 'clamp-1' : 'clamp-2')}>{asString(entity?.name) || id}</span>
          <ReviewDot id={id} small />
          <IconButton icon="Plus" size="sm" label="Add a place inside" className="map-node-add nodrag nopan" onClick={(e) => { e.stopPropagation(); void quickCreate('locations', { parent: id }); }} />
        </div>
        {(kind || build || start || inside > 0) && (
          <div className="map-node-kind meta">
            {kind && <span>{kind}</span>}
            {inside > 0 && <span>{inside} inside</span>}
            {build && <Chip hue={build.hue}>{build.label}</Chip>}
            {start && <Chip hue="mint">Open from the start</Chip>}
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

const NODE_TYPES: NodeTypes = { place: PlaceNode };
const EDGE_TYPES: EdgeTypes = { way: WayEdge };

export function PlacesDiagram({ tree, contents, ways, dim, focusRank, selected, onSelect }: {
  tree: PlaceTree; contents: Map<string, Contents>; ways: WayPair[]; dim: Set<string>;
  /** 2 = neither the place nor anything inside it has to do with the story focus. */
  focusRank: (id: string) => number; selected: string | undefined; onSelect: (id: string) => void;
}) {
  const rem = useRemPx();
  const [editing, setEditing] = useState<{ key: string; anchor: Anchor; fresh: boolean } | null>(null);
  const lines = useMemo(() => ways.map((w) => { const label = wordsFor(w); return { key: w.key, a: w.a, b: w.b, label: labelSize(label) }; }), [ways]);
  // Places side by side stand far enough apart for the longest words between them.
  const boxes = useMemo(() => {
    const rankGap = Math.max(8, ...lines.map((l) => l.label.w + 2.5));
    return layoutPlaces(tree, lines.map((l): [string, string] => [l.a, l.b]), (n, e) => layoutGraph(n, e, { direction: 'LR', nodeGap: 2.5, rankGap }));
  }, [tree, lines]);
  // Finding the way round takes a moment on a large map, so it is only done again when something has moved.
  const picture = JSON.stringify([[...boxes], lines]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const routes = useMemo(() => routeWays(boxes, lines), [picture]);
  const openWay = useCallback((key: string, anchor: Anchor) => setEditing({ key, anchor, fresh: false }), []);

  const nodes = useMemo(() => [...boxes].map(([id, b]): PlaceNodeType => {
    const width = b.width * rem;
    const height = b.height * rem;
    return {
      id, type: 'place', position: { x: b.x * rem, y: b.y * rem }, ...(b.parent ? { parentId: b.parent } : {}),
      width, height, measured: { width, height },
      data: { id, inside: tree.kids.get(id)?.length ?? 0, on: id === selected, dim: dim.has(id), faded: focusRank(id) === 2, contents: contents.get(id) ?? NOTHING },
    };
  }), [boxes, tree, rem, selected, dim, focusRank, contents]);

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
  return (
    <>
      <BadgerCanvas<PlaceNodeType, WayEdgeType>
        key={rem} nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} edgeTypes={EDGE_TYPES} fitKey={nodes.length} minimap={nodes.length > 12}
        nodesDraggable={false} nodesConnectable nodesFocusable={false} edgesFocusable={false} elementsSelectable={false}
        connectOnClick={false} connectionMode={ConnectionMode.Loose} connectionRadius={24} onConnectEnd={onConnectEnd} onNodeClick={onNodeClick} onEdgeClick={onEdgeClick} openOnClick={false}
      />
      <Popover open={!!pair} anchor={editing?.anchor ?? null} onClose={close} width="30rem" label="Way between places">
        {pair && <div className="map-way-pop"><WayRows key={pair.key} pair={pair} autoFocus={editing?.fresh} onDone={close} /></div>}
      </Popover>
    </>
  );
}
