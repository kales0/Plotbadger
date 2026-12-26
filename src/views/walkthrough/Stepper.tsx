// The beats down one line, grouped by act: what each one brings, and where the story gets stuck.

import { memo, useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { PlayBeat } from '../../../shared/playthrough.ts';
import { EntityActions, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { useEntity, useIndex } from '../../lib/store.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { CINEMATIC, useCinematics } from '../../story/cinematics.ts';
import { Chip, Icon, IconButton, tipProps } from '../../ui/index.ts';
import { cinematicsAt } from './data.ts';

/** What a beat brings, in words. */
const MARKS: { icon: string; hue: string; count: (s: PlayBeat) => number; label: (n: number) => string }[] = [
  // While no beat has a place, every place counts as reachable, and the number would say nothing.
  { icon: 'MapPin', hue: 'mint', count: (s) => (s.places.length ? s.openLocations.length : 0), label: (n) => plural(n, 'place') },
  { icon: 'MessagesSquare', hue: 'teal', count: (s) => s.dialogues.filter((d) => d.exchanges.some((x) => x.state === 'new')).length, label: (n) => plural(n, 'conversation') },
  { icon: 'Package', hue: 'butter', count: (s) => s.itemsNowObtainable.length, label: (n) => plural(n, 'item') },
  { icon: 'Search', hue: 'coral', count: (s) => s.cluesNowObtainable.length, label: (n) => plural(n, 'clue') },
  { icon: 'Puzzle', hue: 'sky', count: (s) => s.puzzlesNowSolvable.length, label: (n) => plural(n, 'puzzle') },
  { icon: 'KeyRound', hue: 'rose', count: (s) => s.secretsRevealed.length, label: (n) => `${plural(n, 'secret')} out` },
];
const WEIGHTS = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')?.options ?? [];

/** One of the beat's own places is still locked when the beat ends. */
const setInLockedPlace = (s: PlayBeat): boolean => s.lockedPlaces.some((l) => s.places.includes(l.id));

export const statusOf = (s: PlayBeat): 'blocked' | 'fine' | 'empty' => (s.blockers.length ? 'blocked' : s.modelled ? 'fine' : 'empty');

const BeatStep = memo(function BeatStep({ step, cinematics, selected, faded, onSelect }: { step: PlayBeat; cinematics: number; selected: boolean; faded: boolean; onSelect: (id: string) => void }) {
  const { beat } = step;
  const flash = useFlash(beat.id);
  const summary = usePlainText(beat.summary ?? '');
  const ref = useRef<HTMLButtonElement>(null);
  const status = statusOf(step);
  useEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  const weight = WEIGHTS.find((o) => o.value === beat.weight)?.label;
  const marks = MARKS.map((m) => ({ ...m, n: m.count(step) })).filter((m) => m.n > 0);
  const locked = setInLockedPlace(step);
  return (
    <li className={cx('play-step', `is-${asString(beat.weight) || 'major'}`, beat.parent && 'is-moment', faded && 'is-away')}>
      <button ref={ref} type="button" data-step={beat.id} className={cx('play-step-main', selected && 'is-selected', flash && 'flash')} aria-current={selected ? 'step' : undefined} onClick={() => onSelect(beat.id)}>
        <span className="play-dot" aria-hidden />
        <span className={cx('play-step-text', faded && 'is-unfocused')}>
          <span className="row gap-2">
            <span className="play-step-name grow">{asString(beat.name) || beat.id}</span>
            <ReviewDot id={beat.id} />
            {status === 'blocked' && <Chip hue="coral">{step.blockers.length} missing</Chip>}
          </span>
          {summary && <span className="meta clamp-2">{summary}</span>}
          <span className="play-marks">
              {weight && <span className="play-mark is-word">{weight}</span>}
              {locked && <span className="play-mark" data-hue="coral"><Icon name="Lock" size="sm" />set in a locked place</span>}
              {status !== 'blocked' && !locked && !(status === 'empty' && cinematics) && <span className="play-mark is-word">{status === 'fine' ? 'Nothing missing' : 'Nothing set yet'}</span>}
              {marks.map((m) => <span key={m.label(2)} data-hue={m.hue} className="play-mark"><Icon name={m.icon} size="sm" />{m.label(m.n)}</span>)}
              {cinematics > 0 && <span data-hue={CINEMATIC.hue} className="play-mark"><Icon name={CINEMATIC.icon} size="sm" />{plural(cinematics, 'cinematic')}</span>}
          </span>
        </span>
      </button>
      <EntityActions id={beat.id} className="ent-quiet is-corner" />
    </li>
  );
});

/** The list folded down to its dots: every beat is still one click away, and the beat being read has the room. */
export function Rail({ steps, selected, onSelect, onShow }: { steps: PlayBeat[]; selected: string | undefined; onSelect: (id: string) => void; onShow: () => void }) {
  return (
    <nav className="play-rail" aria-label="Beats">
      <IconButton icon="PanelLeftOpen" size="sm" label="Show the list of beats" onClick={onShow} />
      <ol className="play-rail-line">
        {steps.map((s, i) => {
          const { beat } = s;
          const name = asString(beat.name) || beat.id;
          const here = beat.id === selected;
          return (
            <li key={beat.id} className={cx('play-step', `is-${asString(beat.weight) || 'major'}`, beat.parent && 'is-moment', i > 0 && steps[i - 1].act !== s.act && 'is-new-act')}>
              <button type="button" className={cx('play-rail-step', here && 'is-selected', statusOf(s) === 'blocked' && 'is-blocked')} aria-current={here ? 'step' : undefined} aria-label={name} {...tipProps(name)} onClick={() => onSelect(beat.id)}>
                <span className="play-dot" aria-hidden />
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

function ActHead({ id }: { id: string | undefined }) {
  const act = useEntity(id);
  return <div className="play-act label">{act ? asString(act.name) || act.id : 'No act'}</div>;
}

export function Stepper({ steps, selected, onSelect, bring }: {
  steps: PlayBeat[]; selected: string | undefined; onSelect: (id: string) => void;
  /** Goes up when another act or beat is in focus: bring its beats into view. */
  bring: number;
}) {
  const focus = useViewFocus();
  const story = useStoryFocus();
  const index = useIndex();
  const allCinematics = useCinematics();
  const counts = useMemo(() => new Map(steps.map((s) => { const { own, entering } = cinematicsAt(s, allCinematics); return [s.beat.id, own.length + entering.length]; })), [steps, allCinematics]);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!bring || !selected || !story.beats.has(selected)) return;
    const rowOf = (id: string | undefined) => (id ? box.current?.querySelector(`[data-step="${CSS.escape(id)}"]`) : undefined);
    rowOf(steps.find((s) => story.beats.has(s.beat.id))?.beat.id)?.scrollIntoView({ block: 'start' });
    rowOf(selected)?.scrollIntoView({ block: 'nearest' });
  }, [bring]);   // eslint-disable-line react-hooks/exhaustive-deps
  const groups: { act: string | undefined; steps: PlayBeat[] }[] = [];
  for (const s of steps) {
    const tail = groups[groups.length - 1];
    if (tail && tail.act === s.act) tail.steps.push(s);
    else groups.push({ act: s.act, steps: [s] });
  }
  const onKeyDown = (e: KeyboardEvent) => {
    const by = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    // Keys pressed in a menu opened from a beat arrive here as well.
    if (!by || !e.currentTarget.contains(e.target as Node)) return;
    e.preventDefault();
    const next = steps[steps.findIndex((s) => s.beat.id === selected) + by];
    if (!next) return;
    onSelect(next.beat.id);
    box.current?.querySelector<HTMLElement>(`[data-step="${CSS.escape(next.beat.id)}"]`)?.focus({ preventScroll: true });
  };
  return (
    <nav className="play-steps" aria-label="Beats" ref={box} onKeyDown={onKeyDown}>
      {groups.map((g, i) => (
        <section key={`${g.act ?? ''}${i}`} aria-label={asString(index.byId.get(g.act ?? '')?.name) || 'No act'}>
          <ActHead id={g.act} />
          <ol className="play-line">{g.steps.map((s) => <BeatStep key={s.beat.id} step={s} cinematics={counts.get(s.beat.id) ?? 0} selected={s.beat.id === selected} faded={s.beat.id !== selected && focus.level(s.beat.id) === 'out'} onSelect={onSelect} />)}</ol>
        </section>
      ))}
    </nav>
  );
}
