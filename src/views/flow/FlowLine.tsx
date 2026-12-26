// A line between two beats. Hovering offers "+" at its middle; selecting it opens its controls.

import { memo, useEffect, useRef, useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, EdgeToolbar, getBezierPath } from '@xyflow/react';
import type { Edge, EdgeProps } from '@xyflow/react';
import { cx } from '../../lib/util.ts';
import { Button, Icon, IconButton, Menu, TextInput, tipProps } from '../../ui/index.ts';
import { useFlowActions } from './context.ts';
import { removeLine, setKind, setLabel } from './edits.ts';
import { dimClass, LINE_KINDS, LINE_LOOK } from './model.ts';
import type { Dim, Line, LineKind } from './model.ts';

export interface FlowLineData extends Record<string, unknown> {
  line: Line;
  dim?: Dim;
  solo?: boolean;
  /** Leads to a beat on another level, drawn as a stub. */
  away?: boolean;
}
export type FlowLineType = Edge<FlowLineData, 'line'>;

const HOVER_LINGER = 350;

export function LineSample({ kind }: { kind: LineKind }) {
  const look = LINE_LOOK[kind];
  return <span className={cx('cv-legend-line', look.line !== 'solid' && `is-${look.line}`, look.hue && 'flow-line-hue')} data-hue={look.hue} aria-hidden />;
}

function LabelField({ line }: { line: Line }) {
  const [text, setText] = useState(line.label);
  const commit = () => { if (text.trim() !== line.label) setLabel(line, text); };
  return (
    <TextInput
      value={text} onChange={setText} onEnter={commit} onBlur={commit}
      placeholder="Label" aria-label="Label" className="flow-line-label"
    />
  );
}

function LineControls({ line, away }: { line: Line; away?: boolean }) {
  const flow = useFlowActions();
  return (
    <div className="cv-panel flow-tools" role="toolbar" aria-label="Line">
      <Menu
        label="Kind of line"
        items={LINE_KINDS.map((k) => ({
          label: <span className="row"><LineSample kind={k.value as LineKind} />{k.label}</span>,
          checked: k.value === line.kind, onSelect: () => setKind(line, k.value as LineKind),
        }))}
        trigger={(p) => <Button size="sm" variant="ghost" iconEnd="ChevronDown" {...p}>{LINE_KINDS.find((k) => k.value === line.kind)?.label ?? line.kind}</Button>}
      />
      <LabelField key={line.label} line={line} />
      {!away && <IconButton size="sm" icon="ArrowLeftRight" label="Reverse direction" onClick={() => flow.reverse(line)} />}
      <IconButton size="sm" icon="Trash2" variant="danger" label="Delete line" onClick={() => removeLine(line)} />
    </div>
  );
}

export const FlowLine = memo(function FlowLine(props: EdgeProps<FlowLineType>) {
  const { id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd } = props;
  const flow = useFlowActions();
  const [hover, setHover] = useState(false);
  const leaving = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(leaving.current), []);
  if (!data) return null;
  const { line } = data;
  const [path, x, y] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const { line: stroke, hue } = LINE_LOOK[line.kind];
  // Every line says what it is, right on the line: her own label if she wrote one, else the kind.
  const text = line.label || (LINE_KINDS.find((k) => k.value === line.kind)?.label ?? line.kind);
  // The label and "+" are React children of this group, so moving onto them does not count as leaving.
  const enter = () => { clearTimeout(leaving.current); setHover(true); };
  const leave = () => { clearTimeout(leaving.current); leaving.current = setTimeout(() => setHover(false), HOVER_LINGER); };
  const insert = (gap: boolean) => (e: React.MouseEvent) => { e.stopPropagation(); setHover(false); flow.insert(line, gap); };
  return (
    <g onMouseEnter={enter} onMouseLeave={leave}>
      <BaseEdge
        path={path} markerEnd={markerEnd} interactionWidth={24}
        className={cx('cv-edge flow-line', `cv-edge-${stroke}`, selected && 'is-selected', hover && 'is-hover', dimClass(data.dim))}
        style={hue && !selected ? { stroke: `var(--${hue}-ink)` } : undefined}
      />
      {text && (
        <EdgeLabelRenderer>
          <div
            className={cx('cv-edge-label flow-label', selected && 'is-selected', data.dim && (data.dim === 'focus' ? 'is-unfocused' : 'is-dim'))} data-hue={hue}
            style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}
          >
            {text}
          </div>
        </EdgeLabelRenderer>
      )}
      {hover && !data.solo && !data.away && (
        <EdgeToolbar edgeId={id} x={x} y={y} isVisible alignY="bottom" style={{ zIndex: 5 }} className="flow-insert nopan nodrag is-above">
          <button type="button" className="flow-insert-btn is-main" aria-label="Add a beat here" onClick={insert(false)} {...tipProps('Add a beat here')}><Icon name="Plus" size="sm" /></button>
          <button type="button" className="flow-insert-btn" onClick={insert(true)}>Gap to fill</button>
        </EdgeToolbar>
      )}
      {data.solo && (
        <EdgeToolbar edgeId={id} x={x} y={y} isVisible alignY="top" style={{ zIndex: 1500 }} className="flow-line-tools nopan nodrag nowheel">
          <LineControls line={line} away={data.away} />
        </EdgeToolbar>
      )}
    </g>
  );
});
