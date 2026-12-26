// Where each version of the story splits off, as a small node-and-line diagram.

import { memo, useMemo } from 'react';
import { Handle, Position } from '@xyflow/react';
import type { Node, NodeProps } from '@xyflow/react';
import type { Branch, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { ARROW, layoutGraph, BadgerCanvas, toPx, useRemPx } from '../../canvas/index.ts';
import type { BadgerEdgeType } from '../../canvas/index.ts';
import { ReviewDot, useFlash } from '../../entity/index.ts';
import { asString, clamp, cx } from '../../lib/util.ts';
import { Chip, Icon, IconButton } from '../../ui/index.ts';
import { hueOf, nounFor, parentBranch, STATES, stateOf } from './model.ts';
import type { Contents, Group } from './model.ts';

interface NodeData extends Record<string, unknown> {
  name: string;
  hue: Hue | null;       // null = the shared story
  state: string;
  groups: Group[];
  viewing: boolean;
  onFork: (id: string) => void;
}
type TreeNode = Node<NodeData, 'version'>;

const SHARED = 'shared';
const WIDTH = 17;

/** Beats, characters, secrets and lore first; they say most about how a version differs. */
const FIRST = ['beats', 'characters', 'secrets', 'lore'];
const ranked = (groups: Group[]): Group[] => [...groups].sort((a, b) => (FIRST.indexOf(a.type) + 1 || 9) - (FIRST.indexOf(b.type) + 1 || 9));

const VersionNode = memo(function VersionNode({ id, data, selected }: NodeProps<TreeNode>) {
  const flash = useFlash(id);
  const state = STATES.find((s) => s.value === data.state);
  return (
    <div className={cx('cv-node br-node', selected && 'is-selected', data.state === 'rejected' && 'is-dim', flash && 'flash')} data-hue={data.hue ?? 'slate'}>
      <Handle type="target" position={Position.Left} className="cv-handle" isConnectable={false} />
      <div className="cv-node-head">
        {data.hue ? <span className="br-dot" /> : <span className="cv-node-icon"><Icon name="Layers" size="sm" /></span>}
        <span className="cv-node-name">{data.name}</span>
        <ReviewDot id={id} small />
        <IconButton icon="Plus" size="sm" label={data.hue ? `Fork ${data.name}` : 'New branch'} className="br-node-add nodrag nopan" onClick={(e) => { e.stopPropagation(); data.onFork(id === SHARED ? '' : id); }} />
      </div>
      {data.hue && (
        <div className="row wrap gap-1">
          <Chip hue={state?.hue}>{state?.label ?? data.state}</Chip>
          {data.viewing && <Chip icon="Eye" outline>Viewing</Chip>}
        </div>
      )}
      <div className="br-node-counts">
        {ranked(data.groups).slice(0, 6).map((g) => (
          <span key={g.type} className="br-count" data-hue={COLLECTION_BY_KEY[g.type].hue} title={nounFor(g.type, g.items.length)}>
            <Icon name={COLLECTION_BY_KEY[g.type].icon} size="sm" />{g.items.length}
          </span>
        ))}
        {data.groups.length === 0 && <span className="meta">Nothing of its own yet</span>}
      </div>
      <Handle type="source" position={Position.Right} className="cv-handle" isConnectable={false} />
    </div>
  );
});
const NODE_TYPES = { version: VersionNode };

const shorten = (text: string): string => (text.length > 30 ? `${text.slice(0, 29).trimEnd()}…` : text);

export function BranchTree({ branches, contents, index, selected, viewing, onSelect, onFork }: {
  branches: Branch[]; contents: Contents; index: BadgerIndex; selected: string | null; viewing: string | null;
  onSelect: (id: string) => void; onFork: (id: string) => void;
}) {
  const rem = useRemPx();
  const { nodes, edges, height } = useMemo(() => {
    const rows = [{ id: SHARED, tall: 5 }, ...branches.map((b) => ({ id: b.id, tall: b.name.length > 26 ? 8 : 6.75 }))];
    const links = branches.map((b) => ({ source: parentBranch(b, index)?.id ?? SHARED, target: b.id, fork: index.byId.get(asString(b.forkBeat))?.name }));
    const labelled = links.some((l) => l.fork);
    const at = layoutGraph(rows.map((r) => ({ id: r.id, width: WIDTH, height: r.tall })), links, { direction: 'LR', nodeGap: 1, rankGap: labelled ? 16 : 6 });
    const nodes: TreeNode[] = rows.map((r) => {
      const b = branches.find((x) => x.id === r.id);
      return {
        id: r.id, type: 'version', position: toPx(at.get(r.id) ?? { x: 0, y: 0 }, rem), selected: r.id === selected, draggable: false,
        data: {
          name: b ? b.name : 'Shared by all versions', hue: b ? hueOf(b) : null, state: b ? stateOf(b) : '',
          groups: b ? contents.own.get(b.id) ?? [] : contents.shared, viewing: b?.id === viewing, onFork,
        },
      };
    });
    const edges: BadgerEdgeType[] = links.map((l) => ({
      id: `${l.source}>${l.target}`, type: 'badger', source: l.source, target: l.target, markerEnd: ARROW, data: { label: l.fork ? `after ${shorten(l.fork)}` : undefined },
    }));
    const height = Math.max(...rows.map((r) => (at.get(r.id)?.y ?? 0) + r.tall));
    return { nodes, edges, height };
  }, [branches, contents, index, onFork, rem, selected, viewing]);

  return (
    <div className="br-tree" style={{ height: `${clamp(height * 1.15 + 3, 12, 30)}rem` }}>
      <BadgerCanvas<TreeNode, BadgerEdgeType>
        nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} openOnClick={false} fitKey={`${branches.map((b) => `${b.id}<${asString(b.parent)}`).join()}@${rem}`}
        nodesDraggable={false} zoomOnScroll={false} preventScrolling={false} zoomOnDoubleClick={false}
        onNodeClick={(_, node) => { if (node.id !== SHARED) onSelect(node.id); }}
      />
    </div>
  );
}
