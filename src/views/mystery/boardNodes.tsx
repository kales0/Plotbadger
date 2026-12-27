// The cards on the mystery board.

import { createContext, memo, useContext } from 'react';
import type { Node, NodeProps, NodeTypes } from '@xyflow/react';
import type { Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef, FieldOption } from '../../../shared/schema.ts';
import { optionLabel } from '../../../shared/options.ts';
import { coverOf, EntityArt, EntityPicker, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusFade } from '../../lib/focus.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { openEntity } from '../../lib/router.ts';
import { Button, Chip, Icon, IconButton } from '../../ui/index.ts';
import { setReveal } from './actions.ts';
import { LinkHandles, Warnings } from './linkKit.tsx';

const clueField = (key: string): FieldDef => COLLECTION_BY_KEY.clues.fields.find((f) => f.key === key)!;
export const CLUE_KIND = clueField('kind');
export const SUBTLETIES: FieldOption[] = clueField('subtlety').options ?? [];
/** "Deduction (reasoned from other facts)" is too long for a chip. Text the author typed is left as it is. */
export const kindLabel = (value: unknown): string => CLUE_KIND.options?.find((o) => o.value === value)?.label.replace(/\s*\(.*\)$/, '') ?? optionLabel(CLUE_KIND, value);

/** What nodes can ask the board to do. */
export interface BoardApi { addClueFor: (secretId: string) => void; addSecretIn: (caseId: string | null) => void }
export const BoardContext = createContext<BoardApi>({ addClueFor: () => undefined, addSecretIn: () => undefined });

interface Common extends Record<string, unknown> { id: string; /** Set while a selection decides what stands out; otherwise the story focus does. */ dim?: boolean }
export type ClueNodeType = Node<Common & { herring: boolean; reasons: string }, 'clue'>;
export type SecretNodeType = Node<Common & { support: number; reasons: string; out: boolean }, 'secret'>;
export type BeatNodeType = Node<Common & { clues: number }, 'beat'>;
export type RegionNodeType = Node<{ caseId: string | null }, 'region'>;
export type TextNodeType = Node<{ text: string; actId?: string; width: number }, 'caption'>;
export type BoardNode = ClueNodeType | SecretNodeType | BeatNodeType | RegionNodeType | TextNodeType;

const nameOf = (e: Entity | undefined, id: string): string => asString(e?.name) || id;
const lines = (reasons: string): string[] => (reasons ? reasons.split('\n') : []);

const ClueNode = memo(function ClueNode({ data, selected }: NodeProps<ClueNodeType>) {
  const e = useEntity(data.id);
  const flash = useFlash(data.id);
  const fade = useFocusFade(data.id, data.dim);
  const text = usePlainText(asString(e?.summary) || asString(e?.firstReading));
  const subtlety = SUBTLETIES.find((o) => o.value === e?.subtlety);
  // A clue shows its own picture, or that of the thing that carries it, the person it comes from or the place it is found at.
  const item = useEntity(asString(e?.via) || undefined);
  const person = useEntity(asString(e?.source) || undefined);
  const place = useEntity(asString(e?.foundAt) || undefined);
  const pictured = [e, item, person, place].find((x) => !!coverOf(x));
  return (
    <div className={cx('cv-node mys-node mys-clue', data.herring && 'is-herring', selected && 'is-selected', fade, flash && 'flash')} data-hue={data.herring ? 'slate' : 'coral'}>
      <div className="cv-node-head">
        {pictured
          ? <EntityArt id={pictured.id} shape="square" fixed />
          : <span className="cv-node-icon"><Icon name={asString(e?.kind) === 'deduction' ? 'Lightbulb' : 'Search'} size="sm" /></span>}
        <button type="button" className="lnk-name">{nameOf(e, data.id)}</button>
        <ReviewDot id={data.id} small />
      </div>
      {text && <div className="cv-node-summary clamp-3">{text}</div>}
      {(!!e?.kind || subtlety || data.herring) && (
        <div className="cv-node-foot">
          {data.herring && <Chip outline>Red herring</Chip>}
          {!!e?.kind && <Chip hue="slate">{kindLabel(e.kind)}</Chip>}
          {subtlety && <Chip hue={subtlety.hue}>{subtlety.label}</Chip>}
        </div>
      )}
      <Warnings reasons={lines(data.reasons)} />
      <LinkHandles from to />
    </div>
  );
});

const SecretNode = memo(function SecretNode({ data, selected }: NodeProps<SecretNodeType>) {
  const e = useEntity(data.id);
  const flash = useFlash(data.id);
  const api = useContext(BoardContext);
  const fade = useFocusFade(data.id, data.dim);
  const text = usePlainText(asString(e?.summary) || asString(e?.truth));
  return (
    <div className={cx('cv-node mys-node mys-secret', selected && 'is-selected', fade, flash && 'flash')} data-hue="rose">
      <div className="cv-node-head">
        <span className="cv-node-icon"><Icon name="KeyRound" /></span>
        <button type="button" className="lnk-name title">{nameOf(e, data.id)}</button>
        <ReviewDot id={data.id} small />
      </div>
      {text && <div className="mys-secret-text clamp-4">{text}</div>}
      <div className="cv-node-foot">
        {data.reasons ? <Warnings reasons={lines(data.reasons)} /> : <span className="meta">{plural(data.support, 'clue')}</span>}
      </div>
      <LinkHandles from to />
      {/* Stands on the bottom edge of the card while it is pointed at, so it needs no room inside the card. */}
      {!data.out && (
        <span className="mys-comesout lnk-live nopan">
          <EntityPicker to={['beats']} value={[]} onChange={(ids) => { if (ids[0]) setReveal(data.id, ids[0]); }}
            trigger={(p) => <Button size="sm" variant="soft" icon="Plus" {...p}>Comes out in…</Button>} />
        </span>
      )}
      <span className="mys-addclue lnk-live nopan"><IconButton icon="Plus" size="sm" variant="soft" label="Clue pointing here" onClick={(ev) => { ev.stopPropagation(); api.addClueFor(data.id); }} /></span>
    </div>
  );
});

const BeatNode = memo(function BeatNode({ data, selected }: NodeProps<BeatNodeType>) {
  const e = useEntity(data.id);
  const flash = useFlash(data.id);
  const fade = useFocusFade(data.id, data.dim);
  return (
    <div className={cx('cv-node mys-node mys-beat', e?.weight === 'gap' && 'is-gap', selected && 'is-selected', fade, flash && 'flash')} data-hue="lavender">
      <div className="cv-node-head">
        <span className="cv-node-icon"><Icon name="Workflow" size="sm" /></span>
        <button type="button" className="lnk-name">{nameOf(e, data.id)}</button>
        <ReviewDot id={data.id} small />
        {e?.weight === 'gap' && <Chip outline>Gap</Chip>}
      </div>
      {data.clues > 0 && <div className="meta">{plural(data.clues, 'clue')} available here</div>}
      <LinkHandles from to />
    </div>
  );
});

const RegionNode = memo(function RegionNode({ data }: NodeProps<RegionNodeType>) {
  const e = useEntity(data.caseId ?? undefined);
  const flash = useFlash(data.caseId ?? undefined);
  const api = useContext(BoardContext);
  const name = data.caseId ? nameOf(e, data.caseId) : 'Unfiled';
  return (
    <div className={cx('mys-region', !data.caseId && 'is-unfiled', flash && 'flash')} data-hue="lavender">
      <div className="mys-region-head">
        {data.caseId
          ? <button type="button" className="mys-region-name nopan" title={name} onClick={(ev) => { ev.stopPropagation(); openEntity(data.caseId!); }}><Icon name="FolderSearch" size="sm" /><span className="truncate">{name}</span></button>
          : <span className="mys-region-name"><span className="truncate">{name}</span></span>}
        <span className="nopan"><IconButton icon="Plus" size="sm" label={data.caseId ? 'Secret in this case' : 'Secret'} onClick={(ev) => { ev.stopPropagation(); api.addSecretIn(data.caseId); }} /></span>
      </div>
    </div>
  );
});

const CaptionNode = memo(function CaptionNode({ data }: NodeProps<TextNodeType>) {
  const act = useEntity(data.actId);
  if (!data.actId) return <div className="mys-caption" style={{ width: `${data.width}rem` }}>{data.text}</div>;
  return <button type="button" className="mys-act nopan" style={{ width: `${data.width}rem` }} onClick={(ev) => { ev.stopPropagation(); openEntity(data.actId!); }}>{nameOf(act, data.actId)}</button>;
});

export const BOARD_NODES: NodeTypes = { clue: ClueNode, secret: SecretNode, beat: BeatNode, region: RegionNode, caption: CaptionNode };
