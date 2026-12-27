// One beat of an act as a card: its picture, its name and summary, and what it involves. The cards of an act are
// joined by lines (BeatFlow.tsx). The whole beat is read and managed on the Beats page. Memoised; everything it
// needs arrives as primitives, and its moments arrive as children only while they are unfolded.

import { memo, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import { inBranch } from '../../../shared/graph.ts';
import { coverOf, createAndOpen, EntityActions, EntityArt, EntityChip, MarkdownEditor, ReviewDot, StatusSelect, useFlash } from '../../entity/index.ts';
import { useReviewing } from '../../lib/changes.ts';
import { useIsSelected } from '../../lib/router.ts';
import { patchEntity, useEntity, useBadger } from '../../lib/store.ts';
import { asString, asStrings, cx, plural } from '../../lib/util.ts';
import { CINEMATIC, cinematicPreset, useBeatCinematics } from '../../story/cinematics.ts';
import { heldBy } from '../../story/loose.ts';
import { Chip, Icon, IconButton, Menu, tipProps } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { LINE_KINDS, linesOf } from '../flow/model.ts';
import { BranchDots, ChipRun, CinematicsChip, InsideNote, openInBeats, useInsideCount, WEIGHT, weightClass } from './BeatRow.tsx';
import type { OutlineActions, Step } from './BeatRow.tsx';

/** How many of the beats a beat leads to are named on its card before the rest is counted. */
const LEADS_SHOWN = 3;

const quietly = (p: Promise<unknown>) => { void p.catch(() => undefined); };

/** Earlier and later run left to right on the page, and up and down mean the same. */
const STEPS: Record<string, Step | undefined> = { ArrowLeft: 'up', ArrowUp: 'up', ArrowRight: 'down', ArrowDown: 'down' };

/** A beat this one is tied to that is not the next card. Clicking goes to it on the page. */
function LeadChip({ to, tie, onShow }: { to: string; tie: string; onShow: (id: string) => void }) {
  const other = useEntity(to);
  const name = asString(other?.name) || to;
  return <Chip outline title={tie ? `${tie}: ${name}` : name} onClick={() => onShow(to)}>{name}</Chip>;
}

function Art({ src }: { src: string }) {
  const [broken, setBroken] = useState('');
  if (broken === src) return null;
  return <img className="ol-card-art" src={src} alt="" loading="lazy" draggable={false} onError={() => setBroken(src)} />;
}

export interface BeatCardProps {
  id: string;
  act: string;
  /** First visible moment, '' when there are none or they are folded away. */
  first: string;
  /** The beat the line from this card leads to, '' for the last card of an act. */
  next: string;
  moments: number;
  folded: boolean;
  detailed: boolean;
  /** Shown only because something inside it matches the filters. */
  dim: boolean;
  /** Not in the story focus, or with the Changes switch on not changed. */
  faded: boolean;
  /** Not in the act or beat in focus, whatever changed. */
  apart: boolean;
  spotted: boolean;
  /** Reordering is off while filters hide part of the story. */
  movable: boolean;
  dragging: boolean;
  canUp: boolean;
  canDown: boolean;
  canIn: boolean;
  dots: boolean;
  /** Dragged here and not applied yet. */
  moved: boolean;
  /** Entries put on this beat and not applied yet: ids separated by spaces. */
  attached: string;
  actions: OutlineActions;
  /** The moments, and the field for a new one, while they are on show. */
  children?: ReactNode;
}

export const BeatCard = memo(function BeatCard({ id, act, first, next, moments, folded, detailed, dim, faded, apart, spotted, movable, dragging, canUp, canDown, canIn, dots, moved, attached, actions, children }: BeatCardProps) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  const cinematics = useBeatCinematics(id);
  const reviewing = useReviewing();
  const inside = useInsideCount(id);
  // The beat's own first picture, else that of the first place it happens in.
  const cover = useBadger((s) => coverOf(s.entities[id]) || coverOf(s.entities[asStrings(s.entities[id]?.locations)[0] ?? '']));
  const place = useBadger((s) => asStrings(s.entities[id]?.locations).find((x) => s.entities[x]?.type === 'locations') ?? '');
  // Whatever else is tied to this beat, so that nothing on a beat goes unnamed. A string, so the card only redraws when it changes.
  const held = useBadger((s) => heldBy(id, s.index).filter((x) => s.entities[x]?.type !== 'cinematics' && s.entities[x]?.type !== 'requests' && s.entities[x]?.status !== 'cut').join(' '));
  // The beats it is tied to other than the one its line runs to.
  const leads = useBadger((s) => {
    const beat = s.entities[id];
    if (!beat) return '';
    return [...new Set(linesOf(beat).map((l) => l.to))].filter((to) => {
      const other = s.entities[to];
      return to !== next && other?.type === 'beats' && other.status !== 'cut' && inBranch(other, s.activeBranch, s.index);
    }).join(' ');
  });
  if (!e) return null;

  const name = asString(e.name) || id;
  const weight = WEIGHT?.options?.find((o) => o.value === e.weight);
  const locations = asStrings(e.locations);
  const characters = asStrings(e.characters);
  const others = held.split(' ').filter((x) => x && !locations.includes(x) && !characters.includes(x));
  const added = attached.split(' ').filter((x) => x && !locations.includes(x) && !characters.includes(x) && !others.includes(x));
  const tied = leads.split(' ').filter(Boolean);
  // A beat that holds a change does not fade with the ones where nothing changed.
  const away = (inside > 0 ? apart : faded) && !selected && !spotted;
  const unfolded = !!children;
  const onKey = (ev: KeyboardEvent) => {
    const step = STEPS[ev.key];
    if (!step) return;
    ev.preventDefault();
    actions.step(id, step);
  };
  const more = (): MenuItem[] => [
    { label: 'Open in Beats', icon: 'Footprints', onSelect: () => openInBeats(id) },
    'divider',
    { label: 'Add a beat before this one', icon: 'Plus', onSelect: () => actions.addBeside(id, 'before'), disabled: !movable },
    { label: 'Add a beat after this one', icon: 'Plus', onSelect: () => actions.addBeside(id, 'after'), disabled: !movable },
    { label: 'Add a moment inside', icon: 'CornerDownRight', onSelect: () => actions.addMoment(id), disabled: !movable },
    { label: 'Cinematic here', icon: CINEMATIC.icon, onSelect: () => { void createAndOpen('cinematics', cinematicPreset({ beat: id, trigger: 'beat-start' })); } },
    'divider',
    { label: 'Move earlier', icon: 'ArrowLeft', onSelect: () => actions.step(id, 'up'), disabled: !movable || !canUp },
    { label: 'Move later', icon: 'ArrowRight', onSelect: () => actions.step(id, 'down'), disabled: !movable || !canDown },
    { label: 'Make part of the beat before', icon: 'CornerDownRight', onSelect: () => actions.step(id, 'in'), disabled: !movable || !canIn },
  ];
  const tieOf = (to: string): string => {
    const line = linesOf(e).find((l) => l.to === to);
    return line?.label || (LINE_KINDS.find((k) => k.value === line?.kind)?.label ?? '');
  };

  return (
    <div
      role="listitem"
      className={cx('ol-card', weightClass(e.weight), unfolded && 'is-unfolded', dragging && 'is-dragging', flash && 'flash', selected && 'is-selected', spotted && 'is-spotted', e.status === 'cut' && 'is-cut', away ? 'is-away is-unfocused' : dim && 'is-dim')}
      data-hue={weight?.hue ?? 'slate'} data-node={id} data-item={id} data-card="1" data-drop="row" data-beat={id} data-act={act} data-parent="" data-first={first}
    >
      {movable && (
        <button type="button" className="ol-grip" data-handle={id} aria-label={`Move ${name}. Drag, or use the arrow keys.`} onPointerDown={(ev) => actions.beginDrag(id, ev)} onKeyDown={onKey}>
          <Icon name="GripHorizontal" size="sm" />
        </button>
      )}
      <div className="ol-card-main">
        {/* A beat with a place always has a picture: the place's own, or the one drawn for it until it has an image. */}
        {(cover || place) && (
          <div className="ol-card-pic">
            {cover ? <Art src={cover} /> : <EntityArt id={place} shape="wide" fixed className="ol-card-art" />}
            {/* The picture is the way to the whole beat. The button lies over it, so the rest of the card stays free for dragging and for its chips. */}
            <button type="button" className="ol-card-open" aria-label={`Open ${name} in Beats`} onClick={() => openInBeats(id)}>
              <span className="ol-card-open-hint" aria-hidden><Icon name="Footprints" size="sm" />Open in Beats</span>
            </button>
          </div>
        )}
        <div className="ol-card-text">
          <div className="ol-card-head">
            <Menu
              label="Weight"
              items={(WEIGHT?.options ?? []).map((o) => ({ label: <Chip hue={o.hue}>{o.label}</Chip>, checked: o.value === e.weight, onSelect: () => quietly(patchEntity(id, { weight: o.value })) }))}
              trigger={(p) => <button type="button" className="ol-marker" aria-label={`Weight: ${weight?.label ?? 'not set'}`} title={weight?.label ?? 'Weight not set'} {...p}><span className={cx('ol-mark', weightClass(e.weight))} /></button>}
            />
            {/* The tools stand over the end of the first line while the card is pointed at, so the whole name is also in its tooltip. */}
            <div className="ol-card-name" {...tipProps(name)}>
              <MarkdownEditor singleLine value={e.name} className={cx('ent-name', e.weight === 'core' ? 'title' : 'strong')} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} />
            </div>
            {/* The dot is small enough to stand here. The word that takes its place with the Changes switch on is in the foot, clear of the tools. */}
            {!reviewing && <ReviewDot id={id} />}
            <span className="ol-tools">
              <IconButton icon="Footprints" size="sm" label="Open in Beats" onClick={() => openInBeats(id)} />
              <EntityActions id={id} before={more} />
            </span>
          </div>
          {detailed && (
            <div className="ol-summary">
              <MarkdownEditor value={e.summary} className="muted" label="Summary" placeholder="Summary" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
            </div>
          )}
          {tied.length > 0 && (
            <div className="ol-leads">
              <span className="meta">Leads to</span>
              {tied.slice(0, LEADS_SHOWN).map((to) => <LeadChip key={to} to={to} tie={tieOf(to)} onShow={actions.show} />)}
              {tied.length > LEADS_SHOWN && <span className="meta">+{tied.length - LEADS_SHOWN}</span>}
            </div>
          )}
          {((detailed && (locations.length > 0 || characters.length > 0 || cinematics.length > 0 || others.length > 0)) || added.length > 0) && (
            <div className="row wrap gap-1 ol-chips">
              {detailed && <><ChipRun ids={locations} max={3} beat={id} /><ChipRun ids={characters} max={4} beat={id} />{cinematics.length > 0 && <CinematicsChip list={cinematics} beat={id} />}<ChipRun ids={others} max={4} beat={id} /></>}
              {added.map((x) => <EntityChip key={x} id={x} onRemove={() => actions.unattach(x, id)} />)}
              {added.length > 0 && <span className="meta">moved</span>}
            </div>
          )}
          <div className="ol-card-foot">
            <StatusSelect status={e.status} onChange={(status) => quietly(patchEntity(id, { status }))} />
            {reviewing && <ReviewDot id={id} />}
            <InsideNote beat={id} count={inside} />
            {dots && <BranchDots ids={e.branches} />}
            {moved && <span className="meta">moved</span>}
            <span className="spacer" />
            {moments > 0 && (
              <button type="button" className="ol-moments" aria-expanded={!folded} onClick={() => actions.toggleMoments(id)}>
                <Icon name="ChevronRight" size="sm" />{plural(moments, 'moment')}
              </button>
            )}
          </div>
        </div>
      </div>
      {unfolded && <div className="ol-card-moments">{children}</div>}
    </div>
  );
});
