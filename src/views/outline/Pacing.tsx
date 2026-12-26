// The shape of the story as a slim chart: one column per beat, act by act. Height is intensity,
// width is estimated play time.

import { useLayoutEffect, useRef, useState } from 'react';
import { ReviewDot } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { patchEntity } from '../../lib/store.ts';
import { cx } from '../../lib/util.ts';
import { Button, Icon } from '../../ui/index.ts';
import { weightClass } from './BeatRow.tsx';
import { formatMinutes, intensityOf, minutesOf, sumMinutes } from './model.ts';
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

export function Pacing({ sections, numberOf, onGo }: { sections: OutlineSection[]; /** The number an act has on its tab and its heading. */ numberOf: (act: string) => number | undefined; onGo: (id: string) => void }) {
  const focus = useViewFocus();
  const [open, setOpen] = usePref('outline.pacing', true);
  const [editing, setEditing] = useState(false);
  const [lit, setLit] = useState<string | null>(null);
  // An act too narrow for more than a letter or two of its name shows its number and time alone.
  const chart = useRef<HTMLDivElement>(null);
  const [bare, setBare] = useState('');
  const shape = sections.map((s) => `${s.act?.id}:${s.act?.name}:${s.beats.length}:${sumMinutes(s.beats)}`).join('|');
  useLayoutEffect(() => {
    const el = chart.current;
    if (!el) return;
    const fit = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const ids: string[] = [];
      for (const label of el.querySelectorAll<HTMLElement>('.ol-chart-label[data-act]')) {
        const [number, name, time] = ['.ol-tab-number', '.ol-chart-name', '.ol-chart-time'].map((q) => label.querySelector<HTMLElement>(q));
        if (!number || !name) continue;
        const room = label.clientWidth - number.offsetWidth - (time ? time.offsetWidth + 0.375 * rem : 0) - 0.375 * rem;
        if (name.scrollWidth > room && room < 3 * rem) ids.push(label.dataset.act ?? '');
      }
      setBare(ids.join(' '));
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    void document.fonts.ready.then(fit);
    return () => watcher.disconnect();
  }, [shape, open]);
  const bareActs = bare.split(' ');

  const beats = sections.flatMap((s) => s.beats);
  const known = beats.map(minutesOf).filter((m): m is number => m !== undefined);
  // Beats without an estimate get the average width, so they neither vanish nor dominate.
  const usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 1;
  const width = (n: BeatNode) => minutesOf(n) ?? usual;
  const total = sumMinutes(beats);
  const current = lit ? beats.find((b) => b.beat.id === lit) : undefined;
  const level = current && intensityOf(current.beat);
  const minutes = current && minutesOf(current);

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
      {open && (
        <div className="ol-chart-scroll">
          <div ref={chart} className={cx('ol-chart', editing && 'is-editing')}>
            {sections.map((s) => {
              const time = sumMinutes(s.beats);
              const grow = s.beats.reduce((n, b) => n + width(b), 0) || usual;
              const number = s.act && sections.length > 1 ? numberOf(s.act.id) : undefined;
              return (
                <div key={s.act?.id ?? '-'} className="ol-chart-act" style={{ flexGrow: grow, minWidth: `${Math.max(6.5, s.beats.length * 0.875)}rem` }}>
                  <div className="ol-cols">
                    {s.beats.map((b) => <Column key={b.beat.id} node={b} grow={width(b)} editing={editing} lit={lit === b.beat.id} faded={focus.level(b.beat.id) === 'out'} onLight={setLit} onGo={onGo} />)}
                  </div>
                  {/* The name gives way first, so the number and the time stay readable however many acts share the row. */}
                  <div className={cx('meta ol-chart-label', !!s.act && focus.level(s.act.id) === 'out' && 'is-unfocused', !!s.act && bareActs.includes(s.act.id) && 'is-bare')} data-act={number !== undefined ? s.act?.id : undefined} title={s.act ? `${number ? `${number}. ` : ''}${s.act.name}` : undefined}>
                    {number !== undefined && <span className="ol-tab-number" aria-hidden>{number}</span>}
                    <span className="truncate ol-chart-name">{s.act?.name ?? 'Not in an act'}</span>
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
