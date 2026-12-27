// The beats down one line, grouped by act: what each one brings, and where the story gets stuck.

import { memo, useEffect, useMemo, useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { PlayBeat } from '../../../shared/playthrough.ts';
import { EntityActions, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { usePref } from '../../lib/prefs.ts';
import { useBadger, useEntity } from '../../lib/store.ts';
import { asString, asStrings, cx, plural, remPx } from '../../lib/util.ts';
import { changedInside, useChangedInside } from '../../story/changedInside.ts';
import { CINEMATIC, useCinematics } from '../../story/cinematics.ts';
import { Button, Chip, Icon, IconButton, tipProps } from '../../ui/index.ts';
import { cinematicsAt } from './data.ts';

/**
 * What a beat has, in the words of the sections on the beat's own page. Each number is the one beside that
 * section's name there, so the list and the page never say different things about one beat.
 */
const MARKS: { icon: string; hue: string; count: (s: PlayBeat) => number; label: (n: number) => string }[] = [
  { icon: 'MapPin', hue: 'mint', count: (s) => s.places.length, label: (n) => plural(n, 'place') },
  // People: two conversations with one of them are one.
  { icon: 'MessagesSquare', hue: 'teal', count: (s) => new Set(s.dialogues.map((d) => d.character ?? '')).size, label: (n) => plural(n, 'NPC') },
  // With what is only there to look at, so that items and intel add up to the number beside "Items & intel".
  { icon: 'Package', hue: 'butter', count: (s) => s.itemsNowObtainable.length + s.flavorNowObtainable.length, label: (n) => plural(n, 'item') },
  { icon: 'Search', hue: 'coral', count: (s) => s.cluesNowObtainable.length, label: (n) => `${n} intel` },
  { icon: 'Puzzle', hue: 'sky', count: (s) => s.puzzlesNowSolvable.length + s.puzzlesWaiting.length, label: (n) => plural(n, 'puzzle') },
  { icon: 'KeyRound', hue: 'rose', count: (s) => s.secretsRevealed.length, label: (n) => `${plural(n, 'secret')} out` },
];
const NO_ACTS: string[] = [];
const WEIGHTS = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')?.options ?? [];

/** One of the beat's own places is still locked when the beat ends. */
const setInLockedPlace = (s: PlayBeat): boolean => s.lockedPlaces.some((l) => s.places.includes(l.id));

export const statusOf = (s: PlayBeat): 'blocked' | 'fine' | 'empty' => (s.blockers.length ? 'blocked' : s.modelled ? 'fine' : 'empty');

const BeatStep = memo(function BeatStep({ step, cinematics, selected, faded, onSelect }: { step: PlayBeat; cinematics: number; selected: boolean; faded: boolean; onSelect: (id: string) => void }) {
  const { beat } = step;
  const inside = useChangedInside(beat.id);
  const flash = useFlash(beat.id);
  const summary = usePlainText(beat.summary ?? '');
  const ref = useRef<HTMLButtonElement>(null);
  const status = statusOf(step);
  useEffect(() => {
    const row = ref.current;
    const list = row?.closest('.ui-split-scroll');
    if (!selected || !row || !list) return;
    const [r, box] = [row.getBoundingClientRect(), list.getBoundingClientRect()];
    // The act's heading stays at the top of the list and covers what is under it.
    const top = box.top + 2 * remPx();
    const out = Math.max(top - r.top, r.bottom - box.bottom);
    if (out <= 0) return;
    // Stepping to the row next door only nudges the list. A beat from further away comes to the middle, where
    // the beats before and after it can be seen.
    row.scrollIntoView({ block: out > r.height ? 'center' : 'nearest' });
  }, [selected]);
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
              {inside > 0 && <span className="play-mark is-word">{inside} changed inside</span>}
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

/** The heading of an act in the list. It folds the act's beats away; the beat being read stays. */
function ActHead({ id, number, steps, folded, onFold }: { id: string | undefined; number: number | undefined; steps: PlayBeat[]; folded: boolean; onFold: () => void }) {
  const act = useEntity(id);
  // Folded away, a change would go unseen again, so the heading says how many of its beats have one on them or inside them.
  const changed = useBadger((s) => (folded ? steps.filter((x) => !!s.review[x.beat.id] || changedInside(x.beat.id, s.index, s.activeBranch, s.review) > 0).length : 0));
  const stuck = folded ? steps.filter((x) => x.blockers.length > 0).length : 0;
  const name = act ? asString(act.name) || act.id : 'No act';
  const more = [stuck > 0 && `${stuck} with something missing`, changed > 0 && `${changed} changed`].filter(Boolean).join(' · ');
  // Every heading has the same shape: one line that never wraps, and under it one quiet line when there is more to say.
  return (
    <button type="button" className="play-act" aria-expanded={!folded} onClick={onFold}>
      <span className="play-act-line">
        <Icon name="ChevronRight" size="sm" className="play-act-chevron" />
        {number !== undefined && <span className="play-act-number">{number}</span>}
        <span className="label truncate play-act-name" {...tipProps(name)}>{name}</span>
        <span className="play-mark is-word">{plural(steps.length, 'beat')}</span>
      </span>
      {more && <span className="play-act-more">{more}</span>}
    </button>
  );
}

export function Stepper({ steps, selected, onSelect, bring, numbers }: {
  steps: PlayBeat[]; selected: string | undefined; onSelect: (id: string) => void;
  /** Goes up when another act or beat is in focus: bring its beats into view. */
  bring: number;
  /** Act id -> the number it has in the story. */
  numbers: ReadonlyMap<string, number>;
}) {
  const focus = useViewFocus();
  const story = useStoryFocus();
  const allCinematics = useCinematics();
  const counts = useMemo(() => new Map(steps.map((s) => [s.beat.id, cinematicsAt(s, allCinematics).all.length])), [steps, allCinematics]);
  /** The acts whose beats are folded away, remembered per project. '' = the beats in no act. */
  const [savedFolds, setFolds] = usePref<string[]>('play.actsFolded', NO_ACTS);
  const folds = useMemo(() => asStrings(savedFolds), [savedFolds]);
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
    // Keys pressed in a menu opened from a beat arrive here as well. On an act's heading the keys are left alone.
    if (!by || !e.currentTarget.contains(e.target as Node) || !(e.target as Element).closest('.play-line')) return;
    e.preventDefault();
    // Up and Down go through the beats that are on show: those of a folded act are passed over.
    const rows = steps.filter((s) => s.beat.id === selected || !folds.includes(s.act ?? ''));
    const next = rows[rows.findIndex((s) => s.beat.id === selected) + by];
    if (!next) return;
    onSelect(next.beat.id);
    box.current?.querySelector<HTMLElement>(`[data-step="${CSS.escape(next.beat.id)}"]`)?.focus({ preventScroll: true });
  };
  const acts = [...new Set(groups.map((g) => g.act ?? ''))];
  const allFolded = acts.every((a) => folds.includes(a));
  const fold = (act: string) => setFolds(folds.includes(act) ? folds.filter((a) => a !== act) : [...folds, act]);
  return (
    <nav className="play-steps" aria-label="Beats" ref={box} onKeyDown={onKeyDown}>
      {acts.length > 1 && (
        <div className="play-steps-tools">
          <Button size="sm" variant="ghost" icon={allFolded ? 'ChevronDown' : 'ChevronUp'} onClick={() => setFolds(allFolded ? folds.filter((a) => !acts.includes(a)) : [...new Set([...folds, ...acts])])}>
            {allFolded ? 'Open all acts' : 'Fold all acts'}
          </Button>
        </div>
      )}
      {groups.map((g, i) => {
        const folded = folds.includes(g.act ?? '');
        // The beat being read is never folded away: it stays under the heading on its own.
        const shown = folded ? g.steps.filter((s) => s.beat.id === selected) : g.steps;
        return (
          <section key={`${g.act ?? ''}${i}`}>
            <ActHead id={g.act} number={numbers.get(g.act ?? '')} steps={g.steps} folded={folded} onFold={() => fold(g.act ?? '')} />
            {shown.length > 0 && (
              <ol className="play-line">
                {shown.map((s) => (
                  <BeatStep key={s.beat.id} step={s} cinematics={counts.get(s.beat.id) ?? 0} selected={s.beat.id === selected}
                    faded={s.beat.id !== selected && focus.level(s.beat.id) === 'out'} onSelect={onSelect} />
                ))}
              </ol>
            )}
          </section>
        );
      })}
    </nav>
  );
}
