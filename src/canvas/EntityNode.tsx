// The standard node for any canvas: an entity drawn as a pastel card with connection handles.
// Use node type "entity" with data { id }. Views with special needs write their own node but
// should reuse the .cv-node classes so every canvas looks related.

import { memo } from 'react';
import type { ReactNode } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { Hue } from '../../shared/types.ts';
import { useFocusFade } from '../lib/focus.ts';
import { useEntity } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { Icon } from '../ui/index.ts';
import { ReviewDot, StatusChip, useFlash, usePlainText } from '../entity/index.ts';

export interface EntityNodeData extends Record<string, unknown> {
  id: string;                       // entity id
  size?: 'sm' | 'md' | 'lg';        // sm: name only · md: name + summary (default) · lg: hero
  flow?: 'LR' | 'TB';               // where the handles sit (default LR)
  hue?: Hue;                        // override the collection hue (e.g. branch colour)
  kicker?: string;                  // small line above the name
  footer?: ReactNode;               // extra chips under the summary
  dim?: boolean;                    // faded (filtered out, other branch…). Leave it out to follow the story focus
  connectable?: boolean;            // show handles as drag targets (default false: handles are invisible anchors)
  hideStatus?: boolean;
}
export type EntityNodeType = Node<EntityNodeData, 'entity'>;

/** Node widths in rem, for layoutGraph. Heights are estimates; lg cards are taller. */
export const NODE_SIZE = { sm: { width: 11, height: 2.75 }, md: { width: 15, height: 6 }, lg: { width: 19, height: 9 } } as const;

export const EntityNode = memo(function EntityNode({ data, selected }: NodeProps<EntityNodeType>) {
  const entity = useEntity(data.id);
  const flash = useFlash(data.id);
  const fade = useFocusFade(data.id, data.dim);
  const summary = usePlainText(entity?.summary ?? '');
  const size = data.size ?? 'md';
  const def = entity ? COLLECTION_BY_KEY[entity.type] : undefined;
  const hue = data.hue ?? def?.hue ?? 'slate';
  const horizontal = (data.flow ?? 'LR') === 'LR';
  return (
    <div
      className={cx('cv-node', `cv-node-${size}`, selected && 'is-selected', fade, flash && 'flash', entity?.status === 'cut' && 'is-cut', !entity && 'is-missing')}
      data-hue={hue}
    >
      <Handle type="target" position={horizontal ? Position.Left : Position.Top} className={cx('cv-handle', data.connectable && 'is-live')} isConnectable={!!data.connectable} />
      {data.kicker ? <div className="cv-node-kicker meta truncate">{data.kicker}</div> : null}
      <div className="cv-node-head">
        <span className="cv-node-icon"><Icon name={def?.icon ?? 'CircleHelp'} size="sm" /></span>
        <span className="cv-node-name">{entity ? entity.name : data.id}</span>
        <ReviewDot id={data.id} small />
      </div>
      {size !== 'sm' && summary ? <div className={cx('cv-node-summary', size === 'lg' ? 'clamp-4' : 'clamp-2')}>{summary}</div> : null}
      {size !== 'sm' && (data.footer || (entity && !data.hideStatus)) ? (
        <div className="cv-node-foot">
          {entity && !data.hideStatus ? <StatusChip status={entity.status} /> : null}
          {data.footer}
        </div>
      ) : null}
      <Handle type="source" position={horizontal ? Position.Right : Position.Bottom} className={cx('cv-handle', data.connectable && 'is-live')} isConnectable={!!data.connectable} />
    </div>
  );
});
