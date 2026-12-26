// A beat on the canvas. Weight shows in size: core beats are large and tinted, gaps are dashed.

import { memo, useState } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, MATURITY } from '../../../shared/schema.ts';
import { ReviewDot, StatusChip, useFlash, usePlainText } from '../../entity/index.ts';
import { mediaUrl, useEntity, useBadger } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, plural } from '../../lib/util.ts';
import { useBeatCinematics } from '../../story/cinematics.ts';
import { Icon, tipProps } from '../../ui/index.ts';
import { useFlowActions } from './context.ts';
import { branchHue, dimClass, USES } from './model.ts';
import type { Dim, Weight } from './model.ts';

export interface BeatNodeData extends Record<string, unknown> {
  id: string;
  weight: Weight;
  dim?: Dim;
  /** Beats inside this one. */
  moments: number;
}
export type BeatNodeType = Node<BeatNodeData, 'beat'>;

/** Names for a tooltip, read when the tooltip opens. */
function Names({ label, ids }: { label: string; ids: string[] }) {
  const entities = useBadger((s) => s.entities);
  return (
    <span className="flow-tip">
      <span className="strong">{label}</span>
      {ids.map((id) => <span key={id}>{asString(entities[id]?.name) || id}</span>)}
    </span>
  );
}

function Pill({ type, ids, label = COLLECTION_BY_KEY[type].plural }: { type: CollectionKey; ids: string[]; label?: string }) {
  const def = COLLECTION_BY_KEY[type];
  return (
    <span className="flow-pill" data-hue={def.hue} role="img" aria-label={`${label}: ${ids.length}`} {...tipProps(<Names label={label} ids={ids} />)}>
      <Icon name={def.icon} size="sm" />{ids.length}
    </span>
  );
}

function Uses({ beat }: { beat: Entity }) {
  const pills = USES.map((u) => ({ ...u, ids: asStrings(beat[u.key]) })).filter((u) => u.ids.length);
  return <>{pills.map(({ key, type, ids }) => <Pill key={key} type={type} ids={ids} label={key === 'reveals' ? 'Secrets revealed' : undefined} />)}</>;
}

export function BranchDot({ id }: { id: string }) {
  const branch = useEntity(id);
  const name = asString(branch?.name) || id;
  return <span className="flow-dot" data-hue={branchHue(branch)} role="img" aria-label={`Branch: ${name}`} {...tipProps(name)} />;
}

function StatusDot({ status }: { status: unknown }) {
  const m = MATURITY.find((x) => x.value === status) ?? MATURITY[0];
  return <span className="flow-dot is-status" data-hue={m.hue} role="img" aria-label={`Status: ${m.label}`} {...tipProps(m.label)} />;
}

function Thumb({ src }: { src: string }) {
  const [broken, setBroken] = useState('');
  if (broken === src) return null;
  return <img className="flow-thumb" src={mediaUrl(src)} alt="" draggable={false} onError={() => setBroken(src)} />;
}

const SHELL: Record<Weight, string> = { core: 'cv-node-lg flow-core', major: 'flow-major', minor: 'cv-node-sm flow-minor', gap: 'flow-gap' };
const CLAMP: Record<Weight, string> = { core: 'clamp-4 flow-clamp-8', major: 'clamp-4', minor: '', gap: 'clamp-3' };

export const BeatNode = memo(function BeatNode({ data }: NodeProps<BeatNodeType>) {
  const { id, weight, moments } = data;
  const beat = useEntity(id);
  const flash = useFlash(id);
  const summary = usePlainText(asString(beat?.summary));
  const flow = useFlowActions();
  const cinematics = useBeatCinematics(id);
  if (!beat) return null;

  const big = weight === 'core' || weight === 'major';
  const branches = asStrings(beat.branches);
  const image = weight === 'core' ? asString(asRows<{ src?: unknown }>(beat.images)[0]?.src) : '';
  const uses = big && USES.some((u) => asStrings(beat[u.key]).length > 0);
  return (
    <div
      className={cx('cv-node flow-beat', SHELL[weight], dimClass(data.dim), beat.status === 'cut' && 'is-cut', flash && 'flash')}
      data-hue={weight === 'core' ? 'lavender' : 'slate'}
    >
      <Handle type="target" position={Position.Left} className="cv-handle is-live flow-handle" />
      {image && <Thumb src={image} />}
      <div className="cv-node-head">
        {weight === 'gap' && <span className="cv-node-icon"><Icon name="CircleDashed" size="sm" /></span>}
        <span className="cv-node-name ent-name clamp-3">{asString(beat.name) || id}</span>
        <span className="flow-marks">
          <ReviewDot id={id} small />
          {branches.map((b) => <BranchDot key={b} id={b} />)}
          {weight !== 'core' && <StatusDot status={beat.status} />}
        </span>
      </div>
      {weight !== 'minor' && summary && <div className={cx('cv-node-summary', CLAMP[weight])}>{summary}</div>}
      {(weight === 'core' || uses || cinematics.length > 0 || moments > 0) && (
        <div className="cv-node-foot">
          {weight === 'core' && <StatusChip status={beat.status} />}
          {uses && <Uses beat={beat} />}
          {cinematics.length > 0 && <Pill type="cinematics" ids={cinematics.map((c) => c.id)} />}
          {moments > 0 && (
            <button
              type="button" className="flow-moments nodrag" aria-label={`Show the ${plural(moments, 'moment')} inside`}
              onClick={(e) => { e.stopPropagation(); flow.enter(id); }} onDoubleClick={(e) => e.stopPropagation()}
            >
              <Icon name="Layers" size="sm" />{plural(moments, 'moment')}<Icon name="ChevronRight" size="sm" />
            </button>
          )}
        </div>
      )}
      <Handle type="source" position={Position.Right} className="cv-handle is-live flow-handle" />
    </div>
  );
});
