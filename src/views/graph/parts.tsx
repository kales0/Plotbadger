// Nodes and lines of the "Around one entry" canvas.

import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, Handle, Position } from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps } from '@xyflow/react';
import type { CollectionKey } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { ReviewDot, StatusChip, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusLevel } from '../../lib/focus.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, cx, remPx } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import { bowed } from './canvasTools.tsx';
import type { Via } from './ties.ts';

export type SpotNodeType = Node<{ id: string; w: number; h: number; rich: boolean; focus: boolean }, 'spot'>;

export const SpotNode = memo(function SpotNode({ data }: NodeProps<SpotNodeType>) {
  const entity = useEntity(data.id);
  const flash = useFlash(data.id);
  const faded = useFocusLevel(data.id) === 'out' && !data.focus;
  const summary = usePlainText(entity?.summary);
  const def = entity && COLLECTION_BY_KEY[entity.type];
  const name = asString(entity?.name) || data.id;
  return (
    <div className="gr-spot" data-hue={def?.hue ?? 'slate'} style={{ width: `${data.w}rem`, height: `${data.h}rem` }}>
      <Handle id="l" type="source" position={Position.Left} className="cv-handle" isConnectable={false} />
      <button type="button" title={data.rich ? undefined : name} className={cx('cv-node gr-card', data.focus && 'is-focus', data.rich && 'is-rich', faded && 'is-unfocused', flash && 'flash', entity?.status === 'cut' && 'is-cut')}>
        <span className="cv-node-head">
          <span className="cv-node-icon"><Icon name={def?.icon ?? 'Circle'} size="sm" /></span>
          <span className={cx('cv-node-name ent-name', !data.focus && 'truncate')}>{name}</span>
          {entity?.status === 'cut' && !data.focus && <span className="meta">cut</span>}
          <ReviewDot id={data.id} small />
        </span>
        {data.rich && summary ? <span className={cx('cv-node-summary', data.focus ? 'gr-card-text' : 'clamp-2')}>{summary}</span> : null}
        {data.focus && entity ? <span className="cv-node-foot"><StatusChip status={entity.status} /></span> : null}
      </button>
      <Handle id="r" type="source" position={Position.Right} className="cv-handle" isConnectable={false} />
    </div>
  );
});

export type HeadNodeType = Node<{ type: CollectionKey; count?: number; act?: string; w: number }, 'heading'>;

export const HeadNode = memo(function HeadNode({ data }: NodeProps<HeadNodeType>) {
  const act = useEntity(data.act || undefined);
  const def = COLLECTION_BY_KEY[data.type];
  if (data.act !== undefined) return <div className="gr-acthead meta truncate" style={{ width: `${data.w}rem` }}>{data.act ? asString(act?.name) || data.act : 'No act'}</div>;
  return (
    <div className="gr-head" data-hue={def.hue} style={{ width: `${data.w}rem` }}>
      <Icon name={def.icon} size="sm" /><span className="strong">{def.plural}</span>{data.count !== undefined && <span className="meta">{data.count}</span>}
    </div>
  );
});

export type TieEdgeType = Edge<{ label?: string; via: Via; /** The end the label sits near. */ outer: 'source' | 'target'; faint: boolean; lit: boolean }, 'tie'>;

export const TieEdge = memo(function TieEdge(props: EdgeProps<TieEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, markerStart, markerEnd } = props;
  // Lines fan out from the middle, so a label near the outer end has room of its own.
  const t = data?.outer === 'source' ? 0.34 : 0.66;
  const across = sourcePosition !== targetPosition;
  const bow = across ? null : bowed(sourceX, sourceY, targetY, sourcePosition === Position.Left ? 'left' : 'right', 2 * remPx());
  const path = bow ? bow.path : getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition })[0];
  const bend = 3 * (1 - t) * t;
  const x = across ? sourceX + (targetX - sourceX) * (bend / 2 + t ** 3) : bow?.midX ?? sourceX;
  const y = across ? sourceY + (targetY - sourceY) * (bend * t + t ** 3) : bow?.midY ?? sourceY;
  return (
    <>
      <BaseEdge path={path} markerStart={markerStart} markerEnd={markerEnd} interactionWidth={18}
        className={cx('cv-edge gr-line', `is-${data?.via ?? 'field'}`, data?.faint && 'is-faint', data?.lit && 'is-lit')} />
      {data?.label ? (
        <EdgeLabelRenderer>
          <div className={cx('cv-edge-label gr-line-label truncate', data.lit && 'is-lit', data.faint && 'is-faint')} style={{ transform: `translate(-50%, -50%) translate(${x}px, ${y}px)` }}>{data.label}</div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});

export const nodeTypes = { spot: SpotNode, heading: HeadNode };
export const edgeTypes = { tie: TieEdge };
