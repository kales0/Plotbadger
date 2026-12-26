// Where a line leaves for a beat on another level: its name, which takes her there.

import { memo } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import { useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import { useFlowActions } from './context.ts';
import { dimClass } from './model.ts';
import type { Dim } from './model.ts';

export interface AwayNodeData extends Record<string, unknown> {
  /** The beat the line leads to. */
  to: string;
  dim?: Dim;
}
export type AwayNodeType = Node<AwayNodeData, 'away'>;

export const AwayNode = memo(function AwayNode({ data }: NodeProps<AwayNodeType>) {
  const flow = useFlowActions();
  const name = asString(useEntity(data.to)?.name) || data.to;
  return (
    <>
      <Handle type="target" position={Position.Left} className="cv-handle" isConnectable={false} />
      <button
        type="button" className={cx('flow-away nodrag nopan', dimClass(data.dim))}
        aria-label={`Go to ${name}`} onClick={() => flow.goTo(data.to)}
      >
        <Icon name="ArrowRight" size="sm" /><span className="truncate">{name}</span>
      </button>
    </>
  );
});
