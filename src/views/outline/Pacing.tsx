// The shape of the story as a slim chart: one column per beat, act by act. Height is intensity,
// width is estimated play time. Every act is given the room its name needs, so a long story does not fit
// the row. Then a map of the whole story sits above it, with a frame around the part the row shows.

import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import { ReviewDot } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { patchEntity } from '../../lib/store.ts';
import { cx, plural } from '../../lib/util.ts';
import { Button, Icon } from '../../ui/index.ts';
import { useMoreEdges } from './ActTabs.tsx';
import { weightClass } from './BeatRow.tsx';
import { flatten, formatMinutes, intensityOf, minutesOf, sumMinutes } from './model.ts';
import type { BeatNode, OutlineSection } from './model.ts';

const LEVELS = [5, 4, 3, 2, 1];

function Column({ node, grow, editing, lit, faded, onLight, onGo }: { node: BeatNode; grow: number; editing: boolean; lit: boolean; faded: boolean; onLight: (id: string | null) => void; onGo: (id: string) => void }) {
  const { beat } = node;
  const level = intensityOf(beat);
  const label = `${beat.name}, ${level ? `intensity ${level} of 5` : 'intensity not set'}`;
  const bar = <span className="ol-bar" style={level ? { height: `${level * 20}%` } : undefined} />;
  return (
    <div className={cx('ol-col', weightClass(beat.weight), !level && 'is-flat', lit && 'is-lit', faded && 'is-unfocused')} style={{ flexGrow: grow }}
      onPointerEnter={() => onLight(beat.id)} onPointerLeave={() => onLight(null)} onFocus={() => onLight(beat.id)} onBlur={() => onLight(null)}>
      {editing ? (
        <div className="ol-colbox" role="group" aria-label={label}>
          {bar}
          {LEVELS.map((n) => (
            <button key={n} type="button" className="ol-level" aria-pressed={n === level} aria-label={`${beat.name}: ${n === level ? 'clear intensity' : `intensity ${n}`}`}
              onClick={() => { void patchEntity(beat.id, { intensity: n === level ? null : n }).catch(() => undefined); }} />
          ))}
        </div>
      ) : (
        <button type="button" className="ol-colbox" aria-label={`Go to ${label}`} onClick={() => onGo(beat.id)}>{bar}</button>
      )}
      <span className={cx('ol-mark', weightClass(beat.weight))} aria-hidden />
    </div>
  );
}

const actKey = (s: OutlineSection): string => s.act?.id ?? '';

export function Pacing({ sections, numberOf, onGo }: { sections: OutlineSection[]; /** The number an act has on its tab and its heading. */ numberOf: (act: string) => number | undefined; onGo: (id: string) => void }) {
  const focus = useViewFocus();
  const [open, setOpen] = usePref('outline.pacing', true);
  const [editing, setEditing] = useState(false);
  const [lit, setLit] = useState<string | null>(null);
  const [litAct, setLitAct] = useState<string | null>(null);
  // Names are first given room, then shortened to make the acts fit. A story too long even for that keeps its names,
  // scrolls, and gets the map.
  const [fitting, setFitting] = useState<'roomy' | 'snug' | 'long'>('roomy');
  const long = fitting === 'long';
  // On the map every act is at least as wide as its number. With more acts than that leaves room for, they go back to
  // their true widths and every fifth, tenth… is numbered instead. 0 = every act has its number.
  const [step, setStep] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLSpanElement>(null);

  const parts = (): { acts: HTMLElement[]; segs: HTMLElement[] } => ({
    acts: [...(scroll.current?.querySelectorAll<HTMLElement>('.ol-chart-act') ?? [])],
    segs: [...(map.current?.querySelectorAll<HTMLElement>('.ol-map-act') ?? [])],
  });
  /** A place in one strip as the same place in the other: the same act, the same way through it. */
  const across = (x: number, from: HTMLElement[], to: HTMLElement[]): number => {
    const at = Math.max(0, from.findIndex((el, i) => x < el.offsetLeft + el.offsetWidth || i === from.length - 1));
    if (!from[at] || !to[at]) return 0;
    const part = Math.min(1, Math.max(0, (x - from[at].offsetLeft) / (from[at].offsetWidth || 1)));
    return to[at].offsetLeft + part * to[at].offsetWidth;
  };
  /** Puts the frame around the part of the map that the row shows. */
  const sync = () => {
    const row = scroll.current;
    if (!row || !frame.current) return;
    const { acts, segs } = parts();
    const left = across(row.scrollLeft, acts, segs);
    frame.current.style.left = `${left}px`;
    frame.current.style.width = `${Math.max(4, across(row.scrollLeft + row.clientWidth, acts, segs) - left)}px`;
  };
  const shape = sections.map((s) => `${s.act?.id}:${s.act?.name}:${s.beats.length}:${sumMinutes(s.beats)}`).join('|');
  useLayoutEffect(() => {
    const row = scroll.current;
    if (!row) return;
    const fit = () => {
      const chart = row.firstElementChild;
      if (!chart) return;
      const fits = (snug: boolean) => { chart.classList.toggle('is-snug', snug); return row.scrollWidth <= row.clientWidth + 1; };
      const now = fits(false) ? 'roomy' : fits(true) ? 'snug' : 'long';
      // The class is put back by hand because React does not know it was taken off to measure.
      chart.classList.toggle('is-snug', now === 'snug');
      setFitting(now);
      const all = map.current;
      if (all) {
        all.classList.remove('is-dense');
        const count = all.querySelectorAll('.ol-map-act').length;
        const room = (all.clientWidth / Math.max(1, count)) / parseFloat(getComputedStyle(document.documentElement).fontSize);
        // A number and the space around it take about two rem.
        const every = all.scrollWidth > all.clientWidth + 1 ? [5, 10, 25, 50, 100, 250, 500].find((n) => n * room >= 2) ?? 1000 : 0;
        all.classList.toggle('is-dense', every > 0);
        setStep(every);
      }
      sync();
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(row);
    if (row.firstElementChild) watcher.observe(row.firstElementChild);
    void document.fonts.ready.then(fit);
    return () => watcher.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shape, open, fitting]);

  useMoreEdges(scroll, `${shape}|${open}|${fitting}`);

  /** Brings the place under the pointer to the middle of the row. */
  const pan = (e: PointerEvent<HTMLDivElement>) => {
    const row = scroll.current;
    if (!row || !map.current) return;
    const { acts, segs } = parts();
    row.scrollLeft = across(e.clientX - map.current.getBoundingClientRect().left, segs, acts) - row.clientWidth / 2;
  };
  const showAct = (key: string) => {
    const row = scroll.current;
    const act = parts().acts.find((el) => el.dataset.act === key);
    if (row && act) row.scrollLeft = act.offsetLeft + act.offsetWidth / 2 - row.clientWidth / 2;
  };

  const beats = sections.flatMap((s) => s.beats);
  const known = beats.map(minutesOf).filter((m): m is number => m !== undefined);
  // Beats without an estimate get the average width, so they neither vanish nor dominate.
  const usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const width = (n: BeatNode) => minutesOf(n) ?? usual;
  const growOf = (s: OutlineSection) => s.beats.reduce((n, b) => n + width(b), 0) || usual;
  const numberIn = (s: OutlineSection) => (s.act && sections.length > 1 ? numberOf(s.act.id) : undefined);
  const total = sumMinutes(beats);
  const current = lit ? beats.find((b) => b.beat.id === lit) : undefined;
  const level = current && intensityOf(current.beat);
  const minutes = current && minutesOf(current);
  const over = !current && litAct !== null ? sections.find((s) => actKey(s) === litAct) : undefined;
  const overTime = over && sumMinutes(over.beats);

  return (
    <section className={cx('ol-pacing', open && 'is-open')} aria-label="Pacing">
      <header className="row ol-pacing-head">
        <button type="button" className="row gap-1 ol-pacing-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
          <Icon name="ChevronRight" size="sm" /><span className="strong">Pacing</span>
        </button>
        {current ? (
          <span className="row gap-2 ol-readout">
            <span className="strong truncate">{current.beat.name}</span>
            <ReviewDot id={current.beat.id} counted={false} />
            <span className="meta">{level ? `Intensity ${level} of 5` : 'Intensity not set'}{minutes !== undefined && ` · ${formatMinutes(minutes)}`}</span>
          </span>
        ) : over ? (
          <span className="row gap-2 ol-readout">
            <span className="strong truncate">{numberIn(over) !== undefined && `${numberIn(over)}. `}{over.act?.name ?? 'Not in an act'}</span>
            <span className="meta">{plural(flatten(over.beats).length, 'beat')}{overTime !== undefined && ` · ${formatMinutes(overTime)}`}</span>
          </span>
        ) : total !== undefined && <span className="meta">{formatMinutes(total)}{known.length < beats.length && ` from ${known.length} of ${beats.length} beats`}</span>}
        <span className="spacer" />
        {open && (
          <>
            <span className="row gap-1 meta"><span className="ol-mark is-core" data-hue="lavender" />Core</span>
            <span className="row gap-1 meta"><span className="ol-mark is-gap" />Gap</span>
            <Button size="sm" variant={editing ? 'primary' : 'ghost'} icon={editing ? 'Check' : 'Pencil'} aria-pressed={editing} onClick={() => setEditing(!editing)}>{editing ? 'Done' : 'Set intensity'}</Button>
          </>
        )}
      </header>
      {open && long && (
        <div ref={map} className={cx('ol-map', step > 0 && 'is-dense')} style={{ '--digits': String(sections.length).length } as CSSProperties} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); pan(e); }} onPointerMove={(e) => { if (e.buttons & 1) pan(e); }} onPointerLeave={() => setLitAct(null)}>
          {sections.map((s) => {
            const number = numberIn(s);
            return (
              // A click with the mouse has already been followed by the pointer; this is for the keyboard.
              <button key={actKey(s) || '-'} type="button" className={cx('ol-map-act', litAct === actKey(s) && 'is-lit')} style={{ flexGrow: growOf(s) }}
                aria-label={`Show ${number !== undefined ? `${number}. ` : ''}${s.act?.name ?? 'the beats in no act'} in the chart`}
                onPointerEnter={() => setLitAct(actKey(s))} onFocus={() => setLitAct(actKey(s))} onBlur={() => setLitAct(null)} onClick={(e) => { if (e.detail === 0) showAct(actKey(s)); }}>
                <span className="ol-map-cols">
                  {s.beats.map((b) => {
                    const height = intensityOf(b.beat);
                    return <span key={b.beat.id} className={cx('ol-map-col', weightClass(b.beat.weight), !height && 'is-flat', lit === b.beat.id && 'is-lit')} style={{ flexGrow: width(b), height: height ? `${height * 20}%` : undefined }} />;
                  })}
                </span>
                <span className="ol-map-number" aria-hidden>{number !== undefined && (!step || number === 1 || number % step === 0) && <span>{number}</span>}</span>
              </button>
            );
          })}
          <span ref={frame} className="ol-map-frame" aria-hidden />
        </div>
      )}
      {open && (
        <div ref={scroll} className="ol-chart-scroll" onScroll={sync}>
          <div className={cx('ol-chart', editing && 'is-editing', fitting === 'snug' && 'is-snug')}>
            {sections.map((s) => {
              const time = sumMinutes(s.beats);
              const number = numberIn(s);
              const name = s.act?.name ?? 'Not in an act';
              return (
                <div key={actKey(s) || '-'} className={cx('ol-chart-act', long && litAct === actKey(s) && 'is-lit')} data-act={actKey(s)} style={{ flexGrow: growOf(s) }} onPointerEnter={() => setLitAct(actKey(s))} onPointerLeave={() => setLitAct(null)}>
                  <div className="ol-cols" style={{ minWidth: `${s.beats.length * 0.875}rem` }}>
                    {s.beats.map((b) => <Column key={b.beat.id} node={b} grow={width(b)} editing={editing} lit={lit === b.beat.id} faded={focus.level(b.beat.id) === 'out'} onLight={setLit} onGo={onGo} />)}
                  </div>
                  <div className={cx('meta ol-chart-label', !!s.act && focus.level(s.act.id) === 'out' && 'is-unfocused')} title={s.act ? `${number !== undefined ? `${number}. ` : ''}${name}` : undefined}>
                    {number !== undefined && <span className="ol-tab-number" aria-hidden>{number}</span>}
                    <span className="truncate ol-chart-name">{name}</span>
                    {time !== undefined && <span className="ol-chart-time">{formatMinutes(time)}</span>}
                  </div>
                  {/* Never seen: it is what keeps the act wide enough for its number, its name up to a length, and its time. */}
                  <div className="meta ol-chart-label ol-chart-sizer" aria-hidden>
                    {number !== undefined && <span className="ol-tab-number" />}
                    <span className="ol-chart-name">{name}</span>
                    {time !== undefined && <span className="ol-chart-time">{formatMinutes(time)}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}
