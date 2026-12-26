// The standard connecting line: a soft curve with an optional label pill.
// Use edge type "badger" with data { label?, line?, hue?, onClick? }.

import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath } from '@xyflow/react';
import type { Edge, EdgeProps } from '@xyflow/react';
import type { Hue } from '../../shared/types.ts';
import { cx } from '../lib/util.ts';

export interface BadgerEdgeData extends Record<string, unknown> {
  label?: string;
  line?: 'solid' | 'dashed' | 'dotted' | 'strong';   // default solid
  hue?: Hue;                                         // tint the line and label; default neutral
  dim?: boolean;
}
export type BadgerEdgeType = Edge<BadgerEdgeData, 'badger'>;

export const BadgerEdge = memo(function BadgerEdge(props: EdgeProps<BadgerEdgeType>) {
  const { sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd } = props;
  const [path, labelX, labelY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const hue = data?.hue;
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        className={cx('cv-edge', `cv-edge-${data?.line ?? 'solid'}`, selected && 'is-selected', data?.dim && 'is-dim', hue && 'has-hue')}
        style={hue ? { stroke: `var(--${hue}-ink)` } : undefined}
      />
      {data?.label ? (
        <EdgeLabelRenderer>
          <div
            className={cx('cv-edge-label', selected && 'is-selected', data.dim && 'is-dim')}
            data-hue={hue}
            style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});
