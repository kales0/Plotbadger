// When a cinematic plays and what it should make the player feel, as one line of words under its name.

import type { ReactNode } from 'react';
import { EntityChip } from '../entity/EntityChip.tsx';
import { Markdown } from '../entity/Markdown.tsx';
import { patchEntity, useEntity } from '../lib/store.ts';
import { asString } from '../lib/util.ts';
import { Menu } from '../ui/Popover.tsx';
import { TRIGGERS } from './cinematics.ts';
import './story.css';

/** The moment in words. `beat` and `place` say whether a chip with the name follows. */
function words(trigger: string, beat: string, place: string): string {
  switch (trigger) {
    case 'beat-start': return `At the start of${beat}`;
    case 'during': return `During${beat}`;
    case 'beat-end': return `At the end of${beat}`;
    case 'first-enter': return `First time entering${place}`;
    case 'every-enter': return `Every time entering${place}`;
    case 'other': return 'At some other point';
    case '': return 'When does it play?';
    default: return trigger;
  }
}

/**
 * When it plays, then its emotion goal. Clicking the first part changes when it plays.
 * `at` is where the line stands: under a beat the beat is not named again, under a place the place is not.
 */
export function CinematicNote({ id, at }: { id: string; at: 'beat' | 'place' }) {
  const e = useEntity(id);
  if (!e) return null;
  const trigger = asString(e.trigger);
  const beat = asString(e.beat);
  const place = asString(e.location);
  const mood = asString(e.mood).trim();
  const entering = trigger === 'first-enter' || trigger === 'every-enter';
  const inBeat = trigger === 'beat-start' || trigger === 'during' || trigger === 'beat-end';
  const chip = (x: string): ReactNode => <EntityChip id={x} outline />;
  const text = at === 'beat' ? words(trigger, ' the beat', place ? '' : ' a place') : words(trigger, beat ? '' : ' a beat', ' this place');
  return (
    <>
      <Menu
        label="When it plays"
        items={TRIGGERS.map((t) => ({ label: t.label, checked: t.value === trigger, onSelect: () => { void patchEntity(id, { trigger: t.value }).catch(() => undefined); } }))}
        trigger={(p) => <button type="button" className="cine-when" title="Change when it plays" {...p}>{text}</button>}
      />
      {at === 'beat' && place && (entering ? chip(place) : <>at {chip(place)}</>)}
      {at === 'place' && beat && (inBeat ? chip(beat) : <>in {chip(beat)}</>)}
      {mood && <span className="cine-mood">Emotion goal: <Markdown inline text={mood} /></span>}
    </>
  );
}
