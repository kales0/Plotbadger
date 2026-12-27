// The cards on the puzzle chart: puzzles, and the smaller things they need and open up.

import { createContext, memo, useContext } from 'react';
import type { Node, NodeProps, NodeTypes } from '@xyflow/react';
import type { CollectionKey } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { EntityArt, EntityPicker, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusFade } from '../../lib/focus.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { Button, Icon, OptionSelect } from '../../ui/index.ts';
import { LinkHandles, Warnings } from '../mystery/linkKit.tsx';
import { setField } from './actions.ts';
import { DIFFICULTIES } from './model.ts';
import type { PuzzleInfo } from './model.ts';
import { NeedsPicker, opensOf, UnlocksPicker } from './PuzzleSheet.tsx';

export type PuzzleNodeType = Node<{ id: string; /** Set while a selection or a line being drawn decides; otherwise the story focus does. */ dim?: boolean }, 'puzzle'>;
export type ThingNodeType = Node<{ id: string; dim?: boolean; warn: string; joins: boolean }, 'thing'>;
export type ChartNode = PuzzleNodeType | ThingNodeType;

/** Latest reading of every puzzle, for the pickers on the cards. */
export const PuzzleContext = createContext<Map<string, PuzzleInfo>>(new Map());

/** Chip naming the puzzle's place or beat; click it to choose another. */
function PlaceChip({ id, field, to, value }: { id: string; field: string; to: CollectionKey; value: string }) {
  const e = useEntity(value);
  const def = COLLECTION_BY_KEY[to];
  return (
    <EntityPicker to={[to]} value={[value]} onChange={(ids) => { if (ids[0]) setField(id, field, ids[0]); }}
      trigger={(p) => <button type="button" className="ui-optsel puz-chip" data-hue={def.hue} title={`${def.singular}: change`} {...p}><Icon name={def.icon} size="sm" /><span className="truncate">{asString(e?.name) || value}</span></button>} />
  );
}

const PuzzleNode = memo(function PuzzleNode({ data, selected }: NodeProps<PuzzleNodeType>) {
  const e = useEntity(data.id);
  const flash = useFlash(data.id);
  const fade = useFocusFade(data.id, data.dim);
  const all = useContext(PuzzleContext);
  const p = all.get(data.id);
  const text = usePlainText(asString(e?.goal) || asString(e?.summary));
  if (!p || !e) return <div className="cv-node puz-node is-missing">{data.id}</div>;
  return (
    <div className={cx('cv-node puz-node', selected && 'is-selected', fade, flash && 'flash')} data-hue="sky">
      <div className="cv-node-head">
        <span className="cv-node-icon"><Icon name="Puzzle" /></span>
        <button type="button" className="lnk-name title">{asString(e.name) || e.id}</button>
        <ReviewDot id={data.id} small />
      </div>
      {text && <div className="cv-node-summary clamp-3">{text}</div>}
      <div className="cv-node-foot">
        <span className="puz-chips lnk-live nopan" onClick={(ev) => ev.stopPropagation()} onDoubleClick={(ev) => ev.stopPropagation()}>
          {p.location && <PlaceChip id={e.id} field="location" to="locations" value={p.location} />}
          {p.beat && <PlaceChip id={e.id} field="beat" to="beats" value={p.beat} />}
          {!!e.difficulty && <OptionSelect value={asString(e.difficulty)} options={DIFFICULTIES} label="Difficulty" onChange={(v) => setField(e.id, 'difficulty', v)} />}
        </span>
        <span className="meta">{p.steps ? plural(p.steps, 'step') : 'No steps yet'}</span>
      </div>
      <Warnings reasons={p.warnings} />
      <div className="puz-ports lnk-live nopan" onClick={(ev) => ev.stopPropagation()} onDoubleClick={(ev) => ev.stopPropagation()}>
        <NeedsPicker p={p} trigger={(t) => <Button size="sm" variant="ghost" icon="Plus" {...t}>needs…</Button>} />
        <UnlocksPicker p={p} opens={opensOf(p, all)} trigger={(t) => <Button size="sm" variant="ghost" icon="Plus" {...t}>unlocks…</Button>} />
      </div>
      <LinkHandles from to />
    </div>
  );
});

const ThingNode = memo(function ThingNode({ data, selected }: NodeProps<ThingNodeType>) {
  const e = useEntity(data.id);
  const flash = useFlash(data.id);
  const fade = useFocusFade(data.id, data.dim);
  const def = e ? COLLECTION_BY_KEY[e.type] : undefined;
  return (
    <div className={cx('cv-node puz-thing', selected && 'is-selected', fade, flash && 'flash')} data-hue={def?.hue}>
      {/* Its picture, or a drawing of what it is until it has one. A click on it goes to the card, like anywhere else on it. */}
      {e ? <EntityArt id={data.id} shape="square" fixed /> : <span className="cv-node-icon"><Icon name="Circle" size="sm" /></span>}
      <div className="puz-thing-text">
        <div className="cv-node-kicker meta">{def?.singular}</div>
        <div className="cv-node-head">
          <button type="button" className="lnk-name">{asString(e?.name) || data.id}</button>
          <ReviewDot id={data.id} small />
        </div>
      </div>
      <Warnings reasons={data.warn ? [data.warn] : []} />
      <LinkHandles from={data.joins} to />
    </div>
  );
});

export const CHART_NODES: NodeTypes = { puzzle: PuzzleNode, thing: ThingNode };
