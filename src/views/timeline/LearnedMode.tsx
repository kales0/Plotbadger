// "As the player learns it": beats in telling order, each with the events the player finds out about there.

import { memo, useCallback, useMemo, useRef, useState } from 'react';
import type { DragEvent, ReactNode } from 'react';
import type { Beat } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { createAndOpen, EntityActions, EntityChip, EntityPicker, EntityLink, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusLevel, useFocusScroll, useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { openEntity } from '../../lib/router.ts';
import { useBadger } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { focusRows } from '../../shell/FocusControl.tsx';
import { Button } from '../../ui/index.ts';
import { LearnedCard } from './cards.tsx';
import { setLearnedIn } from './edits.ts';
import { useSideScroll } from './hooks.ts';
import { byTime, NO_TRACK, TRACKS } from './model.ts';
import type { ActColumn, Ev } from './model.ts';

const DRAG_TYPE = 'application/x-badger-event';
const WEIGHTS = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')?.options ?? [];

/** Makes an element accept a dragged event. */
function useDropZone(enabled: boolean, onDrop: (id: string) => void) {
  const [over, setOver] = useState(false);
  return {
    over: over && enabled,
    zone: {
      onDragOver: (e: DragEvent) => {
        if (!enabled) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: (e: DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); },
      onDrop: (e: DragEvent) => {
        setOver(false);
        const id = e.dataTransfer.getData(DRAG_TYPE);
        if (!enabled || !id) return;
        e.preventDefault();
        onDrop(id);
      },
    },
  };
}

/** Every event in the order it happened; the ones the player knows by now are filled in, the newest strongest. */
function Known({ order, known, fresh, faded }: { order: Ev[]; known: Set<string>; fresh: Set<string>; faded: boolean }) {
  const n = order.length;
  return (
    <div className={cx('tlb-known', faded && 'is-unfocused')}>
      <span className="meta">{order.filter((e) => known.has(e.id)).length} of {n} events known, {fresh.size} new here</span>
      <svg viewBox={`0 0 ${n} 1`} preserveAspectRatio="none" aria-hidden>
        {order.map((e, i) => <rect key={e.id} x={i + 0.1} width={0.8} y={0} height={1} className={fresh.has(e.id) ? 'is-fresh' : known.has(e.id) ? 'is-known' : undefined} />)}
      </svg>
      <span className="row meta tlb-ends"><span>earliest</span><span className="spacer" /><span>latest</span></span>
    </div>
  );
}

interface Shared {
  dragging: string | null;
  selected: string | null;
  related: Set<string> | null;
  onSelect: (id: string) => void;
  onDrag: (e: DragEvent, id: string) => void;
  onDragEnd: () => void;
}

const card = (ev: Ev, shared: Shared, note?: (ev: Ev) => ReactNode): ReactNode => (
  <div key={ev.id} className="tlb-item">
    <LearnedCard ev={ev} dragging={shared.dragging === ev.id} selected={shared.selected === ev.id} dim={shared.related ? !shared.related.has(ev.id) : undefined}
      onSelect={shared.onSelect} onDrag={shared.onDrag} onDragEnd={shared.onDragEnd} />
    {note?.(ev)}
  </div>
);

const BeatColumn = memo(function BeatColumn({ beat, events, order, known, shared }: { beat: Beat; events: Ev[]; order: Ev[]; known: Set<string>; shared: Shared }) {
  const flash = useFlash(beat.id);
  const faded = useFocusLevel(beat.id) === 'out' && !shared.related;
  const summary = usePlainText(beat.summary);
  const { over, zone } = useDropZone(!!shared.dragging, (id) => setLearnedIn(id, beat.id));
  const weight = WEIGHTS.find((w) => w.value === beat.weight);
  const fresh = useMemo(() => new Set(events.map((e) => e.id)), [events]);
  const add = (id: string) => {
    // Created from the picker, it already carries this beat: open it so it can be filled in.
    if (asString(useBadger.getState().entities[id]?.learnedIn) === beat.id) openEntity(id);
    else setLearnedIn(id, beat.id);
  };
  return (
    <div className={cx('tlb-beat', events.length > 0 && 'has-events', over && 'is-over', shared.dragging && 'is-target', !!shared.related && !shared.related.has(beat.id) && 'is-dim')} data-weight={asString(beat.weight)} {...zone}>
      <button type="button" data-tl={beat.id} className={cx('tlb-head', shared.selected === beat.id && 'is-selected', faded && 'is-unfocused', flash && 'flash')} aria-pressed={shared.selected === beat.id} onClick={() => shared.onSelect(beat.id)} onDoubleClick={() => openEntity(beat.id)}>
        <span className="row gap-1"><span className="tlb-name clamp-2">{asString(beat.name) || beat.id}</span><ReviewDot id={beat.id} small /></span>
        {summary && <span className="meta clamp-3">{summary}</span>}
      </button>
      <EntityActions id={beat.id} className="ent-quiet is-corner" />
      <div className="tlb-rail"><span className="tlb-dot" />{weight && <span className="tlb-weight meta">{weight.label}</span>}</div>
      {events.length > 0 && <Known order={order} known={known} fresh={fresh} faded={faded} />}
      <div className="tlb-stack">{events.map((ev) => card(ev, shared))}</div>
      <EntityPicker to={['events']} value={[]} exclude={[...fresh]} createPreset={{ learnedIn: beat.id }} onChange={([id]) => { if (id) add(id); }} placeholder="Search events or type a new name…"
        trigger={(p) => <Button variant="ghost" size="sm" icon="Plus" className="tlb-add" {...p}>Learned here</Button>} />
    </div>
  );
});

export interface LearnedProps {
  /** Filtered events. */
  events: Ev[];
  acts: ActColumn[];
  selected: string | null;
  related: Set<string> | null;
  onSelect: (id: string) => void;
}

export function LearnedMode({ events, acts, selected, related, onSelect }: LearnedProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<string | null>(null);
  useSideScroll(scroller);
  const focus = useViewFocus();
  const beatsInOrder = useMemo(() => acts.flatMap((a) => a.beats), [acts]);
  useFocusScroll(scroller, 'data-tl', beatsInOrder, useStoryFocus());

  const onDrag = useCallback((e: DragEvent, id: string) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(DRAG_TYPE, id);
    // Changing the page in the same tick as dragstart makes Chrome give up on the drag.
    setTimeout(() => setDragging(id), 0);
  }, []);
  const onDragEnd = useCallback(() => { setTimeout(() => setDragging(null), 0); }, []);
  const shared = useMemo<Shared>(() => ({ dragging, selected, related, onSelect, onDrag, onDragEnd }), [dragging, selected, related, onSelect, onDrag, onDragEnd]);

  const order = useMemo(() => [...events].sort(byTime), [events]);
  const { perBeat, knownAt, elsewhere } = useMemo(() => {
    const beats = beatsInOrder;
    const byBeat = new Map<string, Ev[]>(beats.map((b) => [b.id, []]));
    const lost: Ev[] = [];
    for (const e of order) if (e.learnedIn) (byBeat.get(e.learnedIn) ?? lost).push(e);
    const seen = new Set<string>();
    const at = new Map<string, Set<string>>();
    for (const b of beats) {
      for (const e of byBeat.get(b.id) ?? []) seen.add(e.id);
      at.set(b.id, new Set(seen));
    }
    return { perBeat: byBeat, knownAt: at, elsewhere: lost };
  }, [beatsInOrder, order]);
  const never = useMemo(() => focus.sort(order.filter((e) => !e.learnedIn)), [order, focus]);
  const { over, zone } = useDropZone(!!dragging, (id) => setLearnedIn(id, null));

  return (
    <div className="tlb">
      <div className="tlb-scroll" ref={scroller}>
        <div className="tlb-track">
          {acts.map((a) => (
            <section key={a.key} className="tlb-act" aria-label={asString(a.act?.name) || 'No act'}>
              <header className="tlb-acthead"><span className="tlb-actname strong">{a.act ? <EntityLink id={a.act.id} /> : 'No act'}</span></header>
              <div className="tlb-beats">
                {a.beats.map((b) => <BeatColumn key={b.id} beat={b} events={perBeat.get(b.id) ?? []} order={order} known={knownAt.get(b.id) ?? new Set()} shared={shared} />)}
                {a.beats.length === 0 && (
                  <div className="tlb-beat is-none">
                    <div className="tlb-head"><Button variant="ghost" size="sm" icon="Plus" onClick={() => { void createAndOpen('beats', a.act ? { act: a.act.id } : {}); }}>Add beat</Button></div>
                    <div className="tlb-rail" />
                  </div>
                )}
              </div>
            </section>
          ))}
          {acts.length === 0 && <div className="tlb-empty"><p className="muted">No beats yet</p><Button icon="Plus" onClick={() => { void createAndOpen('beats'); }}>Add beat</Button></div>}
        </div>
      </div>
      <aside className={cx('tlb-never', over && 'is-over', dragging && 'is-target')} aria-label="Never learned" {...zone}>
        <header className="row"><span className="title grow">Never learned</span><span className="meta">{never.length}</span></header>
        {[...TRACKS, NO_TRACK].map((t) => {
          const list = never.filter((e) => e.track === t.key);
          return list.length > 0 && <div key={t.key} className="tlb-group"><span className="label hue-ink" data-hue={t.hue}>{t.label}</span>{focusRows(list, focus, (ev) => card(ev, shared))}</div>;
        })}
        {elsewhere.length > 0 && (
          <div className="tlb-group">
            <span className="label">Learned in a beat not shown here</span>
            {elsewhere.map((ev) => card(ev, shared, (x) => <EntityChip id={x.learnedIn} />))}
          </div>
        )}
      </aside>
    </div>
  );
}
