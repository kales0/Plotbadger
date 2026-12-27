// The dependency chart: what is needed on the left, what it opens up on the right. Drag from one card
// to another to join them; click a line to remove it; click a puzzle to work on it beside the chart.

import { useCallback, useMemo, useState } from 'react';
import type { Connection, Edge, OnConnectEnd } from '@xyflow/react';
import { ARROW, layoutGraph, BadgerCanvas, toPx, useRemPx } from '../../canvas/index.ts';
import type { BadgerEdgeType } from '../../canvas/index.ts';
import { useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { openEntity } from '../../lib/router.ts';
import { cx } from '../../lib/util.ts';
import { CenterOn, FirstView, LinkLine, PointPopover, pointAnchor, readDrop, useMeasured } from '../mystery/linkKit.tsx';
import type { PointAsk } from '../mystery/linkKit.tsx';
import { dropNeed, dropUnlock, join, joinKind, removeRequirement } from './actions.ts';
import { CHART_NODES, PuzzleContext } from './chartNodes.tsx';
import type { ChartNode } from './chartNodes.tsx';
import { downstream, upstream } from './model.ts';
import type { PuzzleMap } from './model.ts';

const PUZZLE = { width: 17, height: 9 };
/** A thing card is as tall as its picture until a warning is added under it. Matches .puz-thing. */
const THING = { width: 14, height: 4.125 };

export interface ChartProps {
  m: PuzzleMap;
  ids: Set<string>;
  nameOf: (id: string) => string;
  selected: string | null;
  onSelect: (id: string | null) => void;
  fitKey: string;
  focus: { id: string | null; at: number };
}

export function Chart({ m, ids, nameOf, selected, onSelect, fitKey, focus }: ChartProps) {
  const rem = useRemPx();
  const story = useStoryFocus();
  const view = useViewFocus();
  const [sizes, onNodesChange] = useMeasured();
  const [ask, setAsk] = useState<PointAsk | null>(null);
  const [from, setFrom] = useState<string | null>(null);

  // Puzzles first and in story order, those in focus before the others: the layout keeps that order from top to bottom where it can.
  const order = useMemo(() => {
    const pick = (keys: Iterable<string>) => story.sort([...keys].filter((id) => ids.has(id)).map((id) => ({ id }))).map((x) => x.id);
    return [...pick(m.puzzles.keys()), ...pick(m.things.keys())];
  }, [m, ids, story]);
  const lines = useMemo(() => m.lines.filter((l) => ids.has(l.source) && ids.has(l.target)), [m, ids]);
  const at = useMemo(() => layoutGraph(
    order.map((id) => { const base = m.puzzles.has(id) ? PUZZLE : THING; return { id, width: base.width, height: (sizes.get(id)?.height ?? base.height * rem) / rem }; }),
    lines, { direction: 'LR', nodeGap: 1.5, rankGap: 5 },
  ), [order, lines, sizes, rem, m]);

  const lit = useMemo(() => (selected && at.has(selected) ? new Set([...upstream(m, selected), ...downstream(m, selected)]) : null), [m, selected, at]);
  const nodes = useMemo(() => order.map((id): ChartNode => {
    const base = { id, position: toPx(at.get(id) ?? { x: 0, y: 0 }, rem), measured: sizes.get(id), selected: id === selected };
    const dim = lit || from ? (!!lit && !lit.has(id)) || (!!from && id !== from && !joinKind(from, id)) : undefined;
    if (m.puzzles.has(id)) return { ...base, type: 'puzzle', data: { id, dim } };
    return { ...base, type: 'thing', data: { id, dim, joins: m.things.get(id)?.type === 'items', warn: m.noSource.has(id) ? 'Nothing says where the player gets this' : '' } };
  }), [order, at, rem, sizes, selected, lit, from, m]);

  const edges = useMemo(() => lines.map((l): BadgerEdgeType => {
    const on = !!lit && lit.has(l.source) && lit.has(l.target);
    return {
      id: `${l.kind}|${l.source}|${l.target}`, type: 'badger', source: l.source, target: l.target, sourceHandle: 'out', targetHandle: 'in', markerEnd: ARROW, selected: on,
      data: { line: l.kind === 'after' ? 'strong' : l.kind === 'needs' ? 'solid' : 'dashed', label: l.kind === 'needs' ? 'needs' : 'unlocks', dim: lit ? !on : view.level(l.source) === 'out' && view.level(l.target) === 'out' },
    };
  }), [lines, lit, view]);

  const isValid = useCallback((c: Connection | Edge) => !!c.source && !!c.target && !!joinKind(c.source, c.target), []);
  const drop = useCallback<OnConnectEnd>((event, state) => {
    setFrom(null);
    const d = readDrop(event, state);
    if (d) join(d.from, d.to);
  }, []);
  const askRemove = useCallback((event: React.MouseEvent, edge: BadgerEdgeType) => {
    const [kind, a, b] = edge.id.split('|');
    const strong = (id: string) => <span className="strong">{nameOf(id)}</span>;
    setAsk({
      anchor: pointAnchor(event.clientX, event.clientY),
      title: kind === 'needs' ? <>{strong(b)} needs {strong(a)}</> : <>{strong(a)} unlocks {strong(b)}</>,
      choices: [{ label: 'Remove line', icon: 'Trash2', danger: true, run: () => (kind === 'needs' ? dropNeed(b, a) : kind === 'after' ? removeRequirement(b, a) : dropUnlock(a, b)) }],
    });
  }, [nameOf]);

  return (
    <PuzzleContext.Provider value={m.puzzles}>
      <div className={cx('view-canvas lnk-canvas', from && 'is-linking')}>
        <BadgerCanvas<ChartNode, BadgerEdgeType>
          nodes={nodes}
          edges={edges}
          nodeTypes={CHART_NODES}
          onNodesChange={onNodesChange}
          openOnClick={false}
          nodesDraggable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          nodesConnectable
          connectOnClick={false}
          connectionDragThreshold={6}
          connectionLineComponent={LinkLine as never}
          isValidConnection={isValid}
          onConnectStart={(_, p) => setFrom(p.nodeId)}
          onConnectEnd={drop}
          onNodeClick={(_, n) => onSelect(n.id)}
          onNodeDoubleClick={(_, n) => openEntity(n.id)}
          onEdgeClick={askRemove}
          onPaneClick={() => onSelect(null)}
          minimap={nodes.length > 40}
        >
          <FirstView fitKey={`${fitKey}|${story.label}|${sizes.size > 0}`} />
          <CenterOn id={focus.id} at={focus.at} />
        </BadgerCanvas>
        <PointPopover ask={ask} onClose={() => setAsk(null)} />
      </div>
    </PuzzleContext.Provider>
  );
}
