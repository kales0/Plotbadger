// "As it happened": three lanes over a shared time axis, with "leads to" lines between events.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import type { Beat } from '../../../shared/types.ts';
import { createAndOpen, EntityChip, EntityPickerPanel } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { asStrings, cx, plural, remPx } from '../../lib/util.ts';
import { Button, Icon, IconButton, Popover } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { BeatChip, EventCard, EventFace } from './cards.tsx';
import { addCause, moveEvent, removeCause } from './edits.ts';
import { useHeights, usePointerDrag, useSideScroll } from './hooks.ts';
import { AXIS_H, curveBetween, curvesBetween, dropAt, LABEL_W, layoutTimeline, wordsOn, yearAt } from './layout.ts';
import type { Box, Curve, Density, Drop, LaneBox, Layout } from './layout.ts';
import { whenLabel } from './model.ts';
import type { Ev, Line, Track } from './model.ts';

const rem = (n: number): string => `${n}rem`;
const place = (b: Box) => ({ left: rem(b.x), top: rem(b.y), width: rem(b.w), height: rem(b.h) });

/** Empty space of a lane. A click adds an event there; the marker under the pointer says which year it would get.
 *  While something is selected (`busy`), a click only lets go of it. */
function LaneSpace({ lane, layout, busy, onAdd, onRelease }: { lane: LaneBox; layout: Layout; busy: boolean; onAdd: (track: Track, year?: number) => void; onRelease: () => void }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  const locate = (e: { clientX: number; clientY: number; currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = remPx();
    return { x: (e.clientX - r.left) / px, y: (e.clientY - r.top) / px };
  };
  const year = at ? yearAt(layout, at.x + LABEL_W) : undefined;
  return (
    <div className="tl-lane" style={{ top: rem(lane.y), height: rem(lane.h), left: rem(LABEL_W) }}
      onPointerMove={(e) => { if (e.pointerType !== 'touch') setAt(e.target === e.currentTarget ? locate(e) : null); }}
      onPointerLeave={() => setAt(null)}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        if (busy) onRelease();
        else onAdd(lane.track, yearAt(layout, locate(e).x + LABEL_W));
      }}
    >
      {at && !busy && !lane.empty && <span className="tl-spot" style={{ left: rem(at.x), top: rem(at.y) }}><Icon name="Plus" size="sm" />{year}</span>}
      {lane.empty && <Button variant="ghost" icon="Plus" className="tl-lane-add" onClick={() => onAdd(lane.track)}>Add event</Button>}
    </div>
  );
}

/** Room for the words on a line, in rem; the styles use the same sizes. Both fit between two neighbouring cards, beside the one the line runs into. */
const WORDS = { plain: { w: 3.5, h: 1.125 }, backwards: { w: 3.625, h: 3.25 } };

interface LinePopup { from: string; to: string; backwards: boolean; anchor: Anchor }

const pointAnchor = (x: number, y: number): Anchor => ({ getBoundingClientRect: () => ({ top: y, bottom: y, left: x, right: x, width: 0, height: 0 }) });

interface Moving { ev: Ev; box: Box; drop: Drop | null }
interface Pulling { from: string; box: Box; x: number; y: number; over: string | null }

export interface HappenedProps {
  events: Ev[];
  beats: Beat[];
  tracks: Track[];
  lines: Line[];
  density: Density;
  stage: { w: number; h: number };
  selected: string | null;
  related: Set<string> | null;
  onSelect: (id: string | null) => void;
  onCreated: (id: string) => void;
}

export function HappenedMode({ events, beats, tracks, lines, density, stage, selected, related, onSelect, onCreated }: HappenedProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [moving, setMoving] = useState<Moving | null>(null);
  const [pulling, setPulling] = useState<Pulling | null>(null);
  const [linePopup, setLinePopup] = useState<LinePopup | null>(null);
  const [linkFrom, setLinkFrom] = useState<{ id: string; anchor: Anchor } | null>(null);
  const focus = useViewFocus();
  const drag = usePointerDrag(scroller);
  useSideScroll(scroller);

  const px = remPx();
  // A little less than the visible area, so rounding never causes a scrollbar.
  const minWidth = Math.max(0, Math.floor((stage.w / px) * 4) / 4 - 0.75);
  const minHeight = Math.max(0, Math.floor((stage.h / px) * 4) / 4 - 0.75);
  const [heights, watch] = useHeights(events, density, px);
  const beatIds = useMemo(() => beats.map((b) => b.id), [beats]);
  const layout = useMemo(() => layoutTimeline({ events, tracks, beatIds, density, heights, minWidth, minHeight }), [events, tracks, beatIds, density, heights, minWidth, minHeight]);
  const curves = useMemo(() => {
    const boxes = [...layout.boxes.values()];
    const pairs = lines.flatMap((line) => {
      const [a, b] = [layout.boxes.get(line.from), layout.boxes.get(line.to)];
      return a && b ? [{ key: line.key, line, a, b }] : [];
    });
    // Lines stay below the row of years and inside the lanes.
    const ways = curvesBetween(pairs, boxes, [AXIS_H + 0.375, layout.height - 0.375]);
    const taken = [...boxes];
    return pairs.map(({ line }) => {
      const curve = ways.get(line.key)!;
      const size = WORDS[line.backwards ? 'backwards' : 'plain'];
      const words = wordsOn(curve, size.w, size.h, taken);
      taken.push(words);
      return { line, curve, words };
    });
  }, [lines, layout]);

  // Dragging outlives a render, and an agent may add events meanwhile: always read the current layout.
  const live = useRef({ layout, drag });
  live.current = { layout, drag };

  const toCanvas = useCallback((x: number, y: number) => {
    const r = inner.current?.getBoundingClientRect();
    const size = remPx();
    return { x: (x - (r?.left ?? 0)) / size, y: (y - (r?.top ?? 0)) / size };
  }, []);

  const grab = useCallback((e: PointerEvent, ev: Ev) => {
    const box = live.current.layout.boxes.get(ev.id);
    if (!box) return;
    const from = toCanvas(e.clientX, e.clientY);
    live.current.drag(e, {
      move: (x, y) => {
        const p = toCanvas(x, y);
        setMoving({ ev, box: { ...box, x: box.x + p.x - from.x, y: box.y + p.y - from.y }, drop: dropAt(live.current.layout, p.x, p.y) });
      },
      drop: (x, y) => {
        const p = toCanvas(x, y);
        const target = dropAt(live.current.layout, p.x, p.y);
        if (target) moveEvent(ev, target);
      },
      end: () => setMoving(null),
    });
  }, [toCanvas]);

  const pull = useCallback((e: PointerEvent, ev: Ev) => {
    const box = live.current.layout.boxes.get(ev.id);
    if (!box) return;
    const under = (p: { x: number; y: number }): string | null => {
      for (const [id, b] of live.current.layout.boxes) if (id !== ev.id && p.x >= b.x - 0.5 && p.x <= b.x + b.w + 0.25 && p.y >= b.y && p.y <= b.y + b.h) return id;
      return null;
    };
    live.current.drag(e, {
      move: (x, y) => { const p = toCanvas(x, y); setPulling({ from: ev.id, box, ...p, over: under(p) }); },
      drop: (x, y) => {
        const target = under(toCanvas(x, y));
        if (target) addCause(ev.id, target);
        else setLinkFrom({ id: ev.id, anchor: pointAnchor(x, y) });
      },
      end: () => setPulling(null),
    });
  }, [toCanvas]);

  const add = async (track: Track, year?: number) => {
    const preset: Preset = { ...(track.key ? { track: track.key } : {}), ...(year === undefined ? {} : { year }) };
    const made = await createAndOpen('events', preset);
    if (made) onCreated(made.id);
  };

  const showLine = (line: Line, x: number, y: number) => setLinePopup({ from: line.from, to: line.to, backwards: line.backwards, anchor: pointAnchor(x, y) });
  const lineTone = (l: Line) => cx(l.backwards && 'is-backwards', related
    ? (related.has(l.from) && related.has(l.to) ? 'is-strong' : 'is-dim')
    : focus.level(l.from) === 'out' && focus.level(l.to) === 'out' && 'is-dim');
  const closeLine = useCallback(() => setLinePopup(null), []);
  const closeLink = useCallback(() => setLinkFrom(null), []);
  const target = pulling?.over ? layout.boxes.get(pulling.over) : undefined;
  let pulled: Curve | null = null;
  if (pulling) pulled = curveBetween(pulling.box, target ?? { x: pulling.x, y: pulling.y, w: 0, h: 0 });
  const [popFrom, popTo] = linePopup ? [events.find((e) => e.id === linePopup.from), events.find((e) => e.id === linePopup.to)] : [];

  return (
    <div className="tl-scroll" ref={scroller}>
      <div className="tl-inner" ref={inner} style={{ width: rem(layout.width), height: rem(layout.height) }}>
        <div className="tl-axis" style={{ height: rem(AXIS_H) }}>
          <div className="tl-corner" style={{ width: rem(LABEL_W) }} />
          {layout.undated && <div className="tl-tick is-undated" style={{ left: rem(layout.undated.x0), width: rem(layout.undated.x1 - layout.undated.x0) }}><span>Undated</span></div>}
          {layout.years.map((y) => <div key={y.year} className="tl-tick" style={{ left: rem(y.x0), width: rem(y.x1 - y.x0) }}><span className="strong">{y.year}</span></div>)}
          {layout.breaks.map((b) => <div key={b.x} className="tl-gap meta" style={{ left: rem(b.x), width: rem(b.w) }}>{plural(b.years, 'year')}</div>)}
          {layout.beats && <div className="tl-tick" style={{ left: rem(layout.beats.x0), width: rem(layout.beats.x1 - layout.beats.x0) }}><span>Beats</span></div>}
        </div>

        {layout.undated && <div className="tl-band is-undated" style={{ left: rem(layout.undated.x0 - 0.75), width: rem(layout.undated.x1 - layout.undated.x0 + 1.5), top: rem(AXIS_H) }} />}
        {layout.years.map((y) => <div key={y.year} className="tl-band" style={{ left: rem(y.x0 - 0.75), width: rem(y.x1 - y.x0 + 1.5), top: rem(AXIS_H) }} />)}
        {layout.breaks.map((b) => <div key={b.x} className="tl-break" style={{ left: rem(b.x + b.w / 2), top: rem(AXIS_H) }} />)}

        {layout.lanes.map((lane) => <LaneSpace key={lane.track.key} lane={lane} layout={layout} busy={!!selected} onRelease={() => onSelect(null)} onAdd={(t, y) => { void add(t, y); }} />)}

        <svg className="tl-lines" viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ width: rem(layout.width), height: rem(layout.height) }} aria-hidden>
          {curves.map(({ line, curve }) => (
            <g key={line.key} className={cx('tl-line', lineTone(line))}>
              <path className="tl-line-hit" d={curve.d} onClick={(e) => showLine(line, e.clientX, e.clientY)} />
              <path className="tl-line-stroke" d={curve.d} />
              <path className="tl-line-head" d={curve.head} />
            </g>
          ))}
        </svg>

        {beats.map((b) => {
          const box = layout.boxes.get(b.id);
          return box && <BeatChip key={b.id} beat={b} box={box} selected={selected === b.id} dim={related ? !related.has(b.id) : undefined} onSelect={onSelect} />;
        })}
        {events.map((ev) => {
          const box = layout.boxes.get(ev.id);
          return box && (
            <EventCard key={ev.id} ev={ev} box={box} density={density} ghost={moving?.ev.id === ev.id} selected={selected === ev.id} dim={related ? !related.has(ev.id) : undefined}
              onSelect={onSelect} onGrab={grab} onPull={pull} watch={watch} />
          );
        })}

        {curves.map(({ line, words }) => (
          <button key={line.key} type="button" className={cx('tl-words', lineTone(line))} style={place(words)} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); showLine(line, r.left, r.bottom); }}>
            {line.backwards ? 'leads to an earlier date' : 'leads to'}
          </button>
        ))}

        {pulled && (
          <svg className="tl-lines is-top" viewBox={`0 0 ${layout.width} ${layout.height}`} style={{ width: rem(layout.width), height: rem(layout.height) }} aria-hidden>
            <g className="tl-line is-strong"><path className="tl-line-stroke" d={pulled.d} /><path className="tl-line-head" d={pulled.head} /></g>
          </svg>
        )}
        {target && <div className="tl-drop is-join" style={place(target)} />}
        {moving?.drop && <div className={cx('tl-drop', moving.drop.join && 'is-join')} style={place(moving.drop.mark)} />}
        {moving && (
          <div className="tl-card is-placed is-carried" style={place(moving.box)}>
            <EventFace ev={moving.ev} density={density} />
          </div>
        )}

        {layout.lanes.map((lane) => (
          <div key={lane.track.key} className="tl-labelrow" style={{ top: rem(lane.y), height: rem(lane.h) }}>
            <div className="tl-label" data-hue={lane.track.hue} style={{ width: rem(LABEL_W) }}>
              <span className="strong">{lane.track.label}</span>
              <IconButton icon="Plus" size="sm" label={lane.track.key ? `Add event to ${lane.track.label}` : 'Add event'} onClick={() => { void add(lane.track); }} />
            </div>
          </div>
        ))}
      </div>

      <Popover open={!!linePopup} onClose={closeLine} anchor={linePopup?.anchor ?? null} width="20rem" label="Line">
        {linePopup && (
          <div className="stack gap-2 tl-pop">
            <div className="row wrap gap-1"><EntityChip id={linePopup.from} /><span className="meta">leads to</span><EntityChip id={linePopup.to} /></div>
            {linePopup.backwards && popFrom && popTo && <p className="tl-pop-warn meta">{whenLabel(popFrom)} comes after {whenLabel(popTo)}</p>}
            <div><Button size="sm" variant="danger" icon="Trash2" onClick={() => { removeCause(linePopup.from, linePopup.to); closeLine(); }}>Remove line</Button></div>
          </div>
        )}
      </Popover>
      <Popover open={!!linkFrom} onClose={closeLink} anchor={linkFrom?.anchor ?? null} width="22rem" label="Leads to">
        {linkFrom && (
          <EntityPickerPanel to={['events', 'beats']} value={[]} allowCreate={false} placeholder="Leads to…" onClose={closeLink}
            exclude={[linkFrom.id, ...asStrings(events.find((e) => e.id === linkFrom.id)?.causes)]} onChange={([id]) => { if (id) addCause(linkFrom.id, id); }} />
        )}
      </Popover>
    </div>
  );
}
