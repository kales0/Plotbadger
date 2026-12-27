// The outline as clean prose, for reading the story through from the top.

import type { Entity } from '../../../shared/types.ts';
import { ChangeChip, Markdown } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { asString, cx } from '../../lib/util.ts';
import { cinematicName, useBeatCinematics } from '../../story/cinematics.ts';
import { flatten } from './model.ts';
import type { BeatNode, OutlineSection } from './model.ts';

/** Where a cinematic stands in the text of its beat. One that plays on entering a place opens the beat it is first met in. */
const OPENS = ['beat-start', 'first-enter', 'every-enter'];
const placeOf = (cinematic: Entity): 'start' | 'during' | 'end' => (OPENS.includes(asString(cinematic.trigger)) ? 'start' : cinematic.trigger === 'during' ? 'during' : 'end');

/** "Cinematic: <name>. <what we should see>" */
function ReadCinematic({ cinematic }: { cinematic: Entity }) {
  const name = cinematicName(cinematic);
  const goal = asString(cinematic.visualGoal).trim();
  return <p className="ol-read-cine">Cinematic: {name}{!/[.!?…]$/.test(name) && '.'}{goal && <> <Markdown inline text={goal} /></>}</p>;
}

function ReadBeat({ node, depth, faded }: { node: BeatNode; depth: number; faded?: boolean }) {
  const { beat } = node;
  const Heading = depth ? 'h4' : 'h3';
  const summary = asString(beat.summary).trim();
  const body = asString(beat.body).trim();
  const cinematics = useBeatCinematics(beat.id);
  // Every cinematic the beat's card counts is read here, in the order they play.
  const playing = (place: 'start' | 'during' | 'end') => cinematics.filter((c) => placeOf(c) === place).map((c) => <ReadCinematic key={c.id} cinematic={c} />);
  return (
    <article className={cx('ol-read-beat', depth > 0 && 'is-moment', beat.weight === 'gap' && 'is-gap', faded && 'is-unfocused')}>
      <Heading className={depth ? 'strong' : 'title'}>{beat.name}<ChangeChip id={beat.id} /></Heading>
      {playing('start')}
      {summary && <Markdown text={summary} className={body ? 'muted' : undefined} />}
      {body && <Markdown text={body} />}
      {playing('during')}
      {node.children.map((c) => <ReadBeat key={c.beat.id} node={c} depth={depth + 1} />)}
      {/* The beat ends after the moments inside it. What has no set time comes last. */}
      {playing('end')}
    </article>
  );
}

export function ReadingView({ sections }: { sections: OutlineSection[] }) {
  const focus = useViewFocus();
  // Everything in it is out: a beat fades together with its moments, an act together with its beats.
  const out = (nodes: BeatNode[]) => focus.active && flatten(nodes).every((n) => focus.level(n.beat.id) === 'out');
  return (
    <div className="ol-read">
      {sections.map((s) => {
        const faded = out(s.beats) && (!s.act || focus.level(s.act.id) === 'out');
        return (
          <section key={s.act?.id ?? '-'} className={cx('ol-read-act', faded && 'is-unfocused')}>
            <h2 className="head">{s.act?.name ?? 'Not in an act'}{s.act && <ChangeChip id={s.act.id} />}</h2>
            {s.act && asString(s.act.question).trim() && <p className="muted ol-read-question"><Markdown inline text={s.act.question} /></p>}
            {s.act && asString(s.act.summary).trim() && <Markdown text={s.act.summary} className="muted" />}
            {s.beats.map((b) => <ReadBeat key={b.beat.id} node={b} depth={0} faded={!faded && out([b])} />)}
          </section>
        );
      })}
    </div>
  );
}
