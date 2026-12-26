// One beat in the outline: its marker on the spine, the line you read, and the fields that matter
// when reading the story in order. Memoised; everything it needs arrives as primitives.

import { memo } from 'react';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { Entity, Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { createAndOpen, EntityActions, EntityChip, EntitySheet, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash } from '../../entity/index.ts';
import { navigate, openEntity, useIsSelected } from '../../lib/router.ts';
import { patchEntity, useEntity, useBadger } from '../../lib/store.ts';
import { asString, asStrings, cx, plural } from '../../lib/util.ts';
import { CINEMATIC, cinematicName, cinematicPreset, TRIGGERS, useBeatCinematics } from '../../story/cinematics.ts';
import { heldBy } from '../../story/loose.ts';
import { Chip, Icon, IconButton, Menu, tipProps } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';

export type Step = 'up' | 'down' | 'in' | 'out';

/** Stable callbacks shared by every row. */
export interface OutlineActions {
  toggleOpen: (id: string) => void;
  toggleMoments: (id: string) => void;
  step: (id: string, step: Step) => void;
  beginDrag: (id: string, e: PointerEvent<HTMLElement>) => void;
  addMoment: (id: string) => void;
  /** Takes back putting an entry on a beat, while that is not applied yet. */
  unattach: (id: string, beat: string) => void;
  beginLooseDrag: (id: string, act: string, e: PointerEvent<HTMLElement>) => void;
  stepLoose: (id: string, act: string, step: 'up' | 'down') => void;
  /** Out of `from` and to the end of the list of `to`. '' = no act. */
  placeLoose: (id: string, from: string, to: string) => void;
  /** The acts on show, in order. */
  acts: () => { id: string; name: string }[];
  /** The beats of an act that this entry can be put on, in order. */
  beatsFor: (act: string, id: string) => { id: string; name: string }[];
  /** Puts an entry of an act's list on a beat. */
  attach: (id: string, from: string, beat: string) => void;
}

const WEIGHT = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight');
/** What the row says itself, or says by where it stands. */
const ON_ROW = ['name', 'status', 'weight', 'act', 'parent', 'order', 'story'];
const ON_ROW_DETAILED = [...ON_ROW, 'summary'];

const quietly = (p: Promise<unknown>) => { void p.catch(() => undefined); };

export const weightClass = (weight: unknown): string => (weight === 'core' || weight === 'major' || weight === 'gap' ? `is-${weight}` : 'is-minor');

/** Coloured dots for the versions of the story a beat is limited to. */
export function BranchDots({ ids }: { ids: unknown }) {
  const list = asStrings(ids);
  const names = useBadger((s) => list.map((id) => asString(s.entities[id]?.name) || id).join(', '));
  const hues = useBadger((s) => list.map((id) => asString(s.entities[id]?.color) || 'coral').join(' '));
  if (!list.length) return null;
  const label = `Only in ${names}`;
  return (
    <span className="ol-dots" role="img" aria-label={label} {...tipProps(label)}>
      {hues.split(' ').map((hue, i) => <span key={list[i]} className="ol-dot" data-hue={hue as Hue} />)}
    </span>
  );
}

function ChipRun({ ids, max }: { ids: string[]; max: number }) {
  return (
    <>
      {ids.slice(0, max).map((id) => <EntityChip key={id} id={id} />)}
      {ids.length > max && <span className="meta">+{ids.length - max}</span>}
    </>
  );
}

/** "2 cinematics": opens the only one, or a list to choose from. */
function CinematicsChip({ list }: { list: Entity[] }) {
  const inner = <><Icon name={CINEMATIC.icon} size="sm" />{plural(list.length, 'cinematic')}</>;
  if (list.length === 1) return <button type="button" className="ol-cine" data-hue={CINEMATIC.hue} title={cinematicName(list[0])} onClick={() => openEntity(list[0].id)}>{inner}</button>;
  return (
    <Menu
      label="Cinematics"
      items={list.map((c) => ({ label: cinematicName(c), hint: TRIGGERS.find((t) => t.value === c.trigger)?.label, onSelect: () => openEntity(c.id) }))}
      trigger={(p) => <button type="button" className="ol-cine" data-hue={CINEMATIC.hue} {...p}>{inner}</button>}
    />
  );
}

export interface BeatRowProps {
  id: string;
  act: string;
  parent: string;
  /** First visible moment, '' when there are none or they are folded away. */
  first: string;
  moments: number;
  folded: boolean;
  open: boolean;
  detailed: boolean;
  /** Shown only because something inside it matches the filters. */
  dim: boolean;
  /** Not in the story focus. */
  faded: boolean;
  spotted: boolean;
  /** Reordering is off while filters hide part of the outline. */
  movable: boolean;
  canUp: boolean;
  canDown: boolean;
  canIn: boolean;
  dots: boolean;
  /** Dragged here and not applied yet. */
  moved: boolean;
  /** Entries put on this beat and not applied yet: ids separated by spaces. */
  attached: string;
  actions: OutlineActions;
}

export const BeatRow = memo(function BeatRow({ id, act, parent, first, moments, folded, open, detailed, dim, faded, spotted, movable, canUp, canDown, canIn, dots, moved, attached, actions }: BeatRowProps) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  const cinematics = useBeatCinematics(id);
  // Whatever else is tied to this beat, so that nothing on a beat goes unnamed. A string, so the row only redraws when it changes.
  const held = useBadger((s) => heldBy(id, s.index).filter((x) => s.entities[x]?.type !== 'cinematics' && s.entities[x]?.type !== 'requests' && s.entities[x]?.status !== 'cut').join(' '));
  if (!e) return null;

  const name = asString(e.name) || id;
  const weight = WEIGHT?.options?.find((o) => o.value === e.weight);
  const locations = asStrings(e.locations);
  const characters = asStrings(e.characters);
  const others = held.split(' ').filter((x) => x && !locations.includes(x) && !characters.includes(x));
  const added = attached.split(' ').filter((x) => x && !locations.includes(x) && !characters.includes(x) && !others.includes(x));
  const canOut = !!parent;
  const away = faded && !selected && !spotted;
  const onKey = (ev: KeyboardEvent) => {
    const step = ({ ArrowUp: 'up', ArrowDown: 'down', ArrowRight: 'in', ArrowLeft: 'out' } as Record<string, Step | undefined>)[ev.key];
    if (!step) return;
    ev.preventDefault();
    actions.step(id, step);
  };
  const more: MenuItem[] = [
    { label: 'Add a moment inside', icon: 'CornerDownRight', onSelect: () => actions.addMoment(id), disabled: !movable },
    { label: 'Cinematic here', icon: CINEMATIC.icon, onSelect: () => { void createAndOpen('cinematics', cinematicPreset({ beat: id, trigger: 'beat-start' })); } },
    'divider',
    { label: 'Move up', icon: 'ArrowUp', onSelect: () => actions.step(id, 'up'), disabled: !movable || !canUp },
    { label: 'Move down', icon: 'ArrowDown', onSelect: () => actions.step(id, 'down'), disabled: !movable || !canDown },
    { label: 'Make part of the beat above', icon: 'ArrowRight', onSelect: () => actions.step(id, 'in'), disabled: !movable || !canIn },
    { label: 'Move out of its beat', icon: 'ArrowLeft', onSelect: () => actions.step(id, 'out'), disabled: !movable || !canOut },
  ];

  // Clicking the empty part of a row opens it; everything with its own job keeps it.
  const onRow = (ev: MouseEvent) => {
    if (!(ev.target instanceof Element) || !ev.currentTarget.contains(ev.target)) return;
    if (ev.target.closest('button, a, input, textarea, select, [role="textbox"], .slide, .ol-grip') || window.getSelection()?.isCollapsed === false) return;
    actions.toggleOpen(id);
  };

  return (
    <div
      onClick={onRow}
      className={cx('ol-row', weightClass(e.weight), flash && 'flash', selected && 'is-selected', spotted && 'is-spotted', e.status === 'cut' && 'is-cut', away ? 'is-away' : dim && 'is-dim')}
      data-hue={weight?.hue ?? 'slate'} data-drop="row" data-beat={id} data-act={act} data-parent={parent} data-first={first}
    >
      {movable
        ? <button type="button" className="ol-grip" data-handle={id} aria-label={`Move ${name}. Drag, or use the arrow keys.`} onPointerDown={(ev) => actions.beginDrag(id, ev)} onKeyDown={onKey}><Icon name="GripVertical" size="sm" /></button>
        : <span className="ol-grip" />}
      <Menu
        label="Weight"
        items={(WEIGHT?.options ?? []).map((o) => ({ label: <Chip hue={o.hue}>{o.label}</Chip>, checked: o.value === e.weight, onSelect: () => quietly(patchEntity(id, { weight: o.value })) }))}
        trigger={(p) => <button type="button" className="ol-marker" aria-label={`Weight: ${weight?.label ?? 'not set'}`} title={weight?.label ?? 'Weight not set'} {...p}><span className={cx('ol-mark', weightClass(e.weight))} /></button>}
      />
      <div className={cx('ol-main', away && 'is-unfocused')}>
        <div className="ol-head">
          <div className="ol-name">
            <MarkdownEditor singleLine value={e.name} className={cx('ent-name', e.weight === 'core' ? 'title' : 'strong')} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} />
          </div>
          <ReviewDot id={id} />
          {dots && <BranchDots ids={e.branches} />}
          {moved && <span className="meta">moved</span>}
          <span className="ol-tools">
            <IconButton icon="Workflow" size="sm" label="Show in the story flow" onClick={() => navigate('flow', undefined, { sel: id })} />
            <EntityActions id={id} before={more} />
          </span>
          <StatusSelect status={e.status} onChange={(status) => quietly(patchEntity(id, { status }))} />
          <IconButton icon={open ? 'ChevronUp' : 'ChevronDown'} size="sm" label={open ? 'Show less' : 'Show more'} aria-expanded={open} onClick={() => actions.toggleOpen(id)} />
        </div>
        {detailed && (
          <div className="ol-summary">
            <MarkdownEditor value={e.summary} className="muted" label="Summary" placeholder="Summary" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
          </div>
        )}
        {((detailed && !open && (locations.length > 0 || characters.length > 0 || cinematics.length > 0 || others.length > 0)) || moments > 0 || added.length > 0) && (
          <div className="row wrap gap-1 ol-chips">
            {moments > 0 && (
              <button type="button" className="ol-moments" aria-expanded={!folded} onClick={() => actions.toggleMoments(id)}>
                <Icon name="ChevronRight" size="sm" />{plural(moments, 'moment')}
              </button>
            )}
            {detailed && !open && <><ChipRun ids={locations} max={3} /><ChipRun ids={characters} max={4} />{cinematics.length > 0 && <CinematicsChip list={cinematics} />}<ChipRun ids={others} max={4} /></>}
            {added.map((x) => <EntityChip key={x} id={x} onRemove={() => actions.unattach(x, id)} />)}
            {added.length > 0 && <span className="meta">moved</span>}
          </div>
        )}
        <Slide open={open}><div className="ol-sheet"><EntitySheet id={id} omit={detailed ? ON_ROW_DETAILED : ON_ROW} dense /></div></Slide>
      </div>
    </div>
  );
});
