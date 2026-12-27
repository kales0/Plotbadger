// The story's progression as one line: every top-level beat in telling order, grouped by act.

import { memo, useEffect, useMemo, useRef } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { useFlash } from '../entity/EntityChip.tsx';
import { useOpenEntry } from '../entity/inPlace.ts';
import { useReviewing } from '../lib/changes.ts';
import { setFocusTarget, storyFocus, useFocusTarget, viewFocus } from '../lib/focus.ts';
import { useBadger } from '../lib/store.ts';
import { cx, plural } from '../lib/util.ts';
import { Icon } from '../ui/Icon.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import { CINEMATIC, cinematicName, cinematicsIn } from './cinematics.ts';
import type { Cinematics } from './cinematics.ts';
import { storyModel } from './storyModel.ts';
import type { StoryBeat, StoryModel } from './storyModel.ts';
import './story.css';

export interface StorySpineProps {
  /** Beat ids to emphasise; the others go quiet. A moment inside a beat lights up that beat. Without it, the spine follows the story focus. */
  highlight?: string[];
  /** Beat id drawn as current. */
  selected?: string;
  /** Click a beat. Default: open it where the line stands (inPlace.ts), or else go to it on its own page. An act's name always does that. */
  onPick?: (beatId: string) => void;
  /**
   * sm: dots only · md: dots, act names, and the names that matter where they fit · lg: every beat named.
   * At md and lg a beat with cinematics carries a clapperboard above its mark.
   * At lg an act's name puts the story focus on that act, and takes it off again.
   */
  size?: 'sm' | 'md' | 'lg';
}

/** The story model for the active branch; keeps its identity while the sequence is unchanged. */
export function useStoryModel(): StoryModel {
  return useBadger((s) => storyModel(s.index, s.activeBranch));
}

/** How a beat is named under its mark: every beat in full, only where there is room, or not at all. */
type Naming = 'full' | 'fit' | 'none';

interface DotProps { beat: StoryBeat; label: string; state: string; current: boolean; tab: boolean; naming: Naming; cinematics?: string[] }

const WEIGHT_WORDS: Partial<Record<StoryBeat['weight'], string>> = { core: 'core beat', gap: 'gap to fill' };

function dotClass({ beat, state, current }: DotProps): string {
  return cx('spine-beat', `is-${beat.weight}`, state, current && 'is-current');
}

const Dot = memo(function Dot(p: DotProps) {
  const flash = useFlash(p.beat.id);
  const named = p.naming === 'full';
  const count = p.cinematics?.length ?? 0;
  const words = plural(count, 'cinematic');
  const tip = count > 0 ? (
    <span className="spine-tip">
      {!named && <span className="strong">{p.label}</span>}
      <span className={cx(named && 'strong')}>{words}</span>
      {p.cinematics?.map((name, i) => <span key={i}>{name}</span>)}
    </span>
  ) : named ? undefined : p.label;
  return (
    <button
      type="button" className={dotClass(p)} data-beat={p.beat.id} aria-label={count > 0 ? `${p.label}. ${words}: ${p.cinematics?.join(', ')}` : p.label}
      aria-current={p.current ? 'step' : undefined} tabIndex={p.tab ? 0 : -1} {...tipProps(tip)}
    >
      {count > 0 && <span className="spine-cine" data-hue={CINEMATIC.hue}><Icon name={CINEMATIC.icon} size="sm" />{named && (count === 1 ? 'cinematic' : words)}</span>}
      <span className="spine-dot">{p.beat.weight === 'gap' && '?'}</span>
      {p.naming !== 'none' && (
        <span className={cx('spine-name', p.naming === 'fit' && 'is-fit', flash && 'flash')}>
          <span className="clamp-2">{p.beat.name}</span>
          {p.naming === 'full' && WEIGHT_WORDS[p.beat.weight] && <span className="spine-weight">{WEIGHT_WORDS[p.beat.weight]}</span>}
        </span>
      )}
    </button>
  );
});

/** Dots only, without live subscriptions: this one appears in every row of a list. */
const TinyDot = memo(function TinyDot(p: DotProps) {
  return <button type="button" className={dotClass(p)} data-beat={p.beat.id} aria-label={p.label} title={p.label} aria-current={p.current ? 'step' : undefined} tabIndex={p.tab ? 0 : -1}><span className="spine-dot" /></button>;
});

/** Arrow keys walk along the beats; the whole spine is one Tab stop. */
function onKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
  const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
  if (!step || !(e.target instanceof HTMLElement) || !e.target.matches('[data-beat]')) return;
  e.preventDefault();
  e.stopPropagation();
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-beat]')];
  all[all.indexOf(e.target) + step]?.focus();
}

/** The dots of a list row have no room for cinematics, so they do not follow them either. */
const NO_CINEMATICS: Cinematics['byBeat'] = new Map();

export const StorySpine = memo(function StorySpine({ highlight, selected, onPick, size = 'md' }: StorySpineProps) {
  const model = useStoryModel();
  const byBeat = useBadger((s) => (size === 'sm' ? NO_CINEMATICS : cinematicsIn(s.index, s.activeBranch).byBeat));
  const target = useFocusTarget();
  // One that lights up something of its own has no use for the focus; at lg its act names still set it.
  const own = highlight && size !== 'lg' ? null : target;
  const story = useBadger((s) => storyFocus(own, s.index, s.activeBranch));
  const reviewing = useReviewing() && !highlight;
  const focus = useBadger((s) => viewFocus(own, reviewing, s.index, s.activeBranch, s.review));
  const box = useRef<HTMLDivElement>(null);
  const current = selected ? model.topOf.get(selected) : undefined;
  // A host's `onPick` knows beats only. An act goes where any other name on the page goes.
  const open = useOpenEntry();

  /** Highlighted top-level beat -> names of the highlighted moments inside it. */
  const lit = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!highlight) {
      if (!focus.active || (focus.changes && !focus.beats.size)) return null;
      for (const id of focus.beats) map.set(model.topOf.get(id) ?? id, []);
      return map;
    }
    const names = useBadger.getState().entities;
    for (const id of highlight) {
      const top = model.topOf.get(id);
      if (!top) continue;
      const inside = map.get(top) ?? [];
      if (top !== id) inside.push(names[id]?.name ?? id);
      map.set(top, inside);
    }
    return map;
  }, [highlight, focus, model]);

  /** Top-level beat -> names of the cinematics in it. One inside a moment counts for its beat and says which moment. */
  const cinematics = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!byBeat.size) return map;
    const { entities } = useBadger.getState();
    // Along the story, so that the names come in the order they play.
    for (const id of model.position.keys()) {
      const top = model.topOf.get(id);
      const here = byBeat.get(id);
      if (!top || !here) continue;
      const names = here.map((c) => (top === id ? cinematicName(c) : `${cinematicName(c)} (in ${entities[id]?.name || id})`));
      map.set(top, [...(map.get(top) ?? []), ...names]);
    }
    return map;
  }, [byBeat, model]);

  // Bring the beats that matter into view when the line is wider than its place.
  const firstLit = lit ? model.acts.flatMap((a) => a.beats).find((b) => lit.has(b.id))?.id : undefined;
  const shownLit = useRef(firstLit);
  useEffect(() => {
    // The current beat comes first, until something else is lit up.
    const wanted = firstLit && firstLit !== shownLit.current ? firstLit : current ?? firstLit;
    shownLit.current = firstLit;
    const el = box.current;
    if (!el || !wanted || el.scrollWidth <= el.clientWidth) return;
    const dot = el.querySelector<HTMLElement>(`[data-beat="${CSS.escape(wanted)}"]`);
    if (!dot) return;
    const mark = dot.getBoundingClientRect();
    const view = el.getBoundingClientRect();
    // Already there: stay still, so that an act's name does not move from under the pointer that clicked it.
    if (mark.left >= view.left && mark.right <= view.right) return;
    el.scrollLeft += mark.left - view.left - el.clientWidth / 2;
  }, [current, firstLit, model, size]);

  if (model.count === 0) return size === 'sm' ? null : <p className="meta spine-none">No beats yet</p>;

  const Beat = size === 'sm' ? TinyDot : Dot;
  const acts = size === 'sm' ? model.acts.filter((a) => a.beats.length) : model.acts;
  const first = acts.find((a) => a.beats.length)?.beats[0]?.id;
  const tabbed = current ?? firstLit ?? first;
  const byFocus = !highlight;
  const ends = { first: acts[0], last: acts[acts.length - 1] };

  return (
    <div
      ref={box} className={cx('spine', `is-${size}`, cinematics.size > 0 && 'has-cinematics')} role="group" aria-label="Beats in story order" data-hue="lavender" onKeyDown={onKeyDown}
      onClick={(e) => {
        const id = e.target instanceof Element ? e.target.closest('[data-beat]')?.getAttribute('data-beat') : null;
        if (!id) return;
        e.stopPropagation();
        (onPick ?? open)(id);
      }}
    >
      {acts.map((act) => {
        const strong = story.active && !!act.id && story.level(act.id) === 'in';
        const chosen = story.active && target?.kind === 'act' && target.id === act.id;
        return (
          <div
            key={act.id || '-none'}
            className={cx('spine-act', !act.beats.length && 'is-empty', act === ends.first && 'is-first', act === ends.last && 'is-last')}
            style={{ '--n': Math.max(1, act.beats.length) } as CSSProperties}
          >
            {size !== 'sm' && (act.id
              ? size === 'lg'
                ? <button type="button" className={cx('spine-label truncate', strong && 'is-focus')} aria-pressed={chosen} title={chosen ? 'Clear focus' : `Focus on ${act.name}`} onClick={(e) => { e.stopPropagation(); setFocusTarget(chosen ? null : { kind: 'act', id: act.id }); }}>{act.name}</button>
                : <button type="button" className={cx('spine-label truncate', strong && 'is-focus')} title={act.name} onClick={(e) => { e.stopPropagation(); open(act.id); }}>{act.name}</button>
              : <span className="spine-label truncate">{act.name}</span>)}
            <div className="spine-track">
              {act.beats.map((beat) => {
                const inside = lit?.get(beat.id);
                return (
                  <Beat
                    key={beat.id} beat={beat}
                    naming={size === 'lg' ? 'full' : size === 'md' && ((inside && !(byFocus && current)) || beat.id === current || (!lit && !current)) ? 'fit' : 'none'}
                    tab={beat.id === tabbed} current={beat.id === current}
                    state={!lit ? '' : !inside ? 'is-quiet' : byFocus ? '' : 'is-lit'}
                    label={inside?.length ? `${beat.name}: ${inside.join(', ')}` : beat.name} cinematics={cinematics.get(beat.id)}
                  />
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
});
