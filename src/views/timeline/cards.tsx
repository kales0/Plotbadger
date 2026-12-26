// The things that stand on the timeline: events and the beats they lead to.

import { memo, useCallback } from 'react';
import type { DragEvent, KeyboardEvent, MouseEvent, PointerEvent } from 'react';
import type { Beat } from '../../../shared/types.ts';
import { EntityActions, EntityChip, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusFade } from '../../lib/focus.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { useIsSelected } from '../../lib/router.ts';
import { Icon, IconButton, tipProps } from '../../ui/index.ts';
import { openInPanel } from './edits.ts';
import type { Watch } from './hooks.ts';
import type { Box, Density } from './layout.ts';
import { trackOf, whenLabel } from './model.ts';
import type { Ev } from './model.ts';

/** Clicks on a chip or button inside a card, or in a menu opened from it, belong to that control, not to the card. */
export const onControl = (target: EventTarget, card: Element): boolean => {
  if (target instanceof Element && !card.contains(target)) return true;
  const hit = target instanceof Element ? target.closest('button, a') : null;
  return !!hit && card.contains(hit);
};

function LearnedIn({ beatId }: { beatId: string }) {
  const beat = useEntity(beatId);
  return <span className={cx('tl-learned meta truncate', !beat && 'is-missing')}>{beat ? `Player learns it in ${asString(beat.name) || beatId}` : `Player learns it in a missing beat (${beatId})`}</span>;
}

function MoreNames({ ids }: { ids: string[] }) {
  return <span className="stack gap-1">{ids.map((id) => <Name key={id} id={id} />)}</span>;
}
function Name({ id }: { id: string }) {
  return <span>{asString(useEntity(id)?.name) || id}</span>;
}

const PEOPLE = 2;

/** inColumn: under a beat, where the beat is plain to see but the lane is not. */
export function EventFace({ ev, density, inColumn }: { ev: Ev; density: Density; inColumn?: boolean }) {
  const text = usePlainText(asString(ev.entity.summary) || ev.entity.body);
  const date = whenLabel(ev);
  const rest = ev.participants.slice(PEOPLE);
  return (
    <>
      <span className="tl-card-top">
        <span className={cx('tl-date', !inColumn && 'truncate')} data-hue={trackOf(ev.track).hue}>{inColumn ? `${trackOf(ev.track).label} · ${date}` : date}</span>
        <span className="spacer" />
        <ReviewDot id={ev.id} small />
      </span>
      <span className={cx('ent-name strong tl-card-name', density === 'compact' || text ? 'clamp-2' : 'clamp-4')}>{ev.name}</span>
      {density === 'comfortable' && text && <span className="meta tl-card-text">{text}</span>}
      {!inColumn && ev.learnedIn && <LearnedIn beatId={ev.learnedIn} />}
      {density === 'comfortable' && ev.participants.length > 0 && (
        <span className="tl-card-people">
          {ev.participants.slice(0, PEOPLE).map((id) => <EntityChip key={id} id={id} />)}
          {rest.length > 0 && <span className="meta" {...tipProps(<MoreNames ids={rest} />)}>+{rest.length} more</span>}
        </span>
      )}
    </>
  );
}

interface Selectable {
  selected: boolean;
  /** Set while something is selected and what it hangs together with stands out; otherwise the story focus decides. */
  dim?: boolean;
  onSelect: (id: string) => void;
}

/** Click selects, double-click opens the drawer; Enter and Space select from the keyboard. */
function pressProps(id: string, { selected, onSelect }: Selectable) {
  return {
    role: 'button', tabIndex: 0, 'aria-pressed': selected, 'data-tl': id,
    onClick: (e: MouseEvent<HTMLElement>) => { e.stopPropagation(); if (!onControl(e.target, e.currentTarget)) onSelect(id); },
    onDoubleClick: (e: MouseEvent<HTMLElement>) => { if (!onControl(e.target, e.currentTarget)) openInPanel(id); },
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      onSelect(id);
    },
  } as const;
}

const rem = (n: number): string => `${n}rem`;

export interface EventCardProps extends Selectable {
  ev: Ev;
  box: Box;
  density: Density;
  /** This card is being dragged; it stays behind as a shadow of itself. */
  ghost: boolean;
  onGrab: (e: PointerEvent, ev: Ev) => void;
  onPull: (e: PointerEvent, ev: Ev) => void;
  /** Takes the card's element, to learn how tall it is. */
  watch: Watch;
}

export const EventCard = memo(function EventCard({ ev, box, density, ghost, onGrab, onPull, watch, ...sel }: EventCardProps) {
  const flash = useFlash(ev.id);
  const open = useIsSelected(ev.id);
  const fade = useFocusFade(ev.id, sel.dim);
  const measure = useCallback((el: HTMLDivElement | null) => (el ? watch(ev.id, el) : undefined), [ev.id, watch]);
  return (
    <div
      ref={measure}
      {...pressProps(ev.id, sel)}
      className={cx('tl-card is-placed', sel.selected && 'is-selected', open && 'is-open', fade, ghost && 'is-ghost', ev.cut && 'is-cut', flash && 'flash')}
      style={{ left: rem(box.x), top: rem(box.y), width: rem(box.w) }}
      onPointerDown={(e) => { if (!onControl(e.target, e.currentTarget)) onGrab(e, ev); }}
    >
      <EventFace ev={ev} density={density} />
      <IconButton icon="PanelRight" size="sm" variant="soft" label="Open in panel" className="tl-open" onClick={() => openInPanel(ev.id)} />
      <button type="button" className="tl-pull" aria-label="Drag to what this leads to" onPointerDown={(e) => { e.stopPropagation(); onPull(e, ev); }} tabIndex={-1}>leads to<Icon name="ArrowRight" size="sm" /></button>
    </div>
  );
}, (a, b) => a.ev === b.ev && a.density === b.density && a.ghost === b.ghost && a.selected === b.selected && a.dim === b.dim && a.onSelect === b.onSelect
  && a.onGrab === b.onGrab && a.onPull === b.onPull && a.watch === b.watch && a.box.x === b.box.x && a.box.y === b.box.y && a.box.w === b.box.w);

/** An event in a column of the "As the player learns it" mode. */
export const LearnedCard = memo(function LearnedCard({ ev, dragging, onDrag, onDragEnd, ...sel }: Selectable & {
  ev: Ev; dragging: boolean; onDrag: (e: DragEvent, id: string) => void; onDragEnd: () => void;
}) {
  const flash = useFlash(ev.id);
  const open = useIsSelected(ev.id);
  const fade = useFocusFade(ev.id, sel.dim);
  return (
    <div
      {...pressProps(ev.id, sel)}
      className={cx('tl-card', sel.selected && 'is-selected', open && 'is-open', fade, dragging && 'is-ghost', ev.cut && 'is-cut', flash && 'flash')}
      draggable onDragStart={(e) => onDrag(e, ev.id)} onDragEnd={onDragEnd}
    >
      <EventFace ev={ev} density="comfortable" inColumn />
      <EntityActions id={ev.id} className="ent-quiet is-corner" />
      <IconButton icon="PanelRight" size="sm" variant="soft" label="Open in panel" className="tl-open" onClick={() => openInPanel(ev.id)} />
    </div>
  );
});

/** A beat that events lead to. */
export const BeatChip = memo(function BeatChip({ beat, box, ...sel }: Selectable & { beat: Beat; box: Box }) {
  const flash = useFlash(beat.id);
  const fade = useFocusFade(beat.id, sel.dim);
  return (
    <div {...pressProps(beat.id, sel)} title={asString(beat.name)} data-hue="lavender"
      className={cx('tl-beat', sel.selected && 'is-selected', fade, beat.weight === 'core' && 'strong', flash && 'flash')}
      style={{ left: rem(box.x), top: rem(box.y), width: rem(box.w), height: rem(box.h) }}
    >
      <Icon name="Workflow" size="sm" /><span className="truncate">{asString(beat.name) || beat.id}</span>
    </div>
  );
});
