// Playing the conversation: tick what the player has, pick what they say, see what comes back.

import { useEffect, useMemo, useRef } from 'react';
import { collectionOfId } from '../../../shared/schema.ts';
import type { Beat, Entity } from '../../../shared/types.ts';
import { EntityChip, Markdown, usePlainText } from '../../entity/index.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { Button, Icon, IconButton, Select } from '../../ui/index.ts';
import { kindOf, REWARDS } from './kinds.ts';
import { availability, isBeat, NEW_SIM, say } from './sim.ts';
import type { Said, Sim, Standing } from './sim.ts';
import type { Tree, Twig } from './tree.ts';

function Tick({ id, on, onChange }: { id: string; on: boolean; onChange: (on: boolean) => void }) {
  const name = useBadger((s) => asString(s.entities[id]?.name)) || id;
  const def = collectionOfId(id);
  return (
    <label className="dlg-tick" data-hue={def?.hue ?? 'slate'}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} />
      <Icon name={def?.icon ?? 'Circle'} size="sm" /><span>{name}</span>
    </label>
  );
}

function PlayerSide({ twig }: { twig: Twig }) {
  const kind = kindOf(twig.row.kind);
  const text = usePlainText(twig.row.prompt);
  return <span className="dlg-side" data-hue={kind.hue}><Icon name={kind.icon} size="sm" /><span><span className="dlg-side-kind">{kind.label}</span>{text}</span></span>;
}

function Turn({ said, twig }: { said: Said; twig: Twig }) {
  const got = REWARDS.reduce<{ verb: string; ids: string[] }[]>((list, r) => {
    const ids = said.got.filter((id) => collectionOfId(id)?.key === r.type);
    const same = list.find((x) => x.verb === r.verb);
    if (same) same.ids.push(...ids);
    else if (ids.length) list.push({ verb: r.verb, ids });
    return list;
  }, []);
  return (
    <li className="dlg-turn">
      <PlayerSide twig={twig} />
      {asString(twig.row.response) ? <Markdown text={twig.row.response} /> : <p className="faint">No response yet</p>}
      {got.map((g) => (
        <div key={g.verb} className="dlg-run"><span className="dlg-run-label"><Icon name="Gift" size="sm" />{g.verb}</span>{g.ids.map((id) => <EntityChip key={id} id={id} />)}</div>
      ))}
    </li>
  );
}

/** What the tick lists are called, in order. Beats are chosen as one story point instead. */
const HELD = [
  { type: 'items', label: 'Items' }, { type: 'clues', label: 'Facts' }, { type: 'secrets', label: 'Secrets' }, { type: 'puzzles', label: 'Puzzles solved' },
];

export function TryIt({ dialogue, tree, sim, onSim, now, beats, place, standing, onClose }: {
  dialogue: Entity; tree: Tree; sim: Sim; onSim: (sim: Sim) => void; now: string; beats: Beat[]; place: Map<string, number>; standing: Standing; onClose: () => void;
}) {
  const index = useIndex();
  const last = useRef<HTMLDivElement>(null);
  const turns = sim.said.length;
  useEffect(() => { if (turns) last.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [turns]);

  const required = useMemo(() => [...new Set(tree.order.flatMap((t) => asStrings(t.row.requires)))], [tree]);
  const held = useMemo(() => {
    const groups = HELD.map((h) => ({ ...h, ids: required.filter((id) => collectionOfId(id)?.key === h.type) }));
    const rest = required.filter((id) => !isBeat(id) && !HELD.some((h) => h.type === collectionOfId(id)?.key));
    return [...groups, { type: 'rest', label: 'Other', ids: rest }].filter((g) => g.ids.length);
  }, [required]);
  const points = useMemo(() => beats.map((b) => {
    // A moment inside a larger beat may leave its act to that beat.
    let up: Entity | undefined = b;
    for (let i = 0; up && !asString(up.act) && i < 20; i++) up = index.byId.get(asString(up.parent));
    const act = asString(index.byId.get(asString(up?.act))?.name);
    return { value: b.id, label: act ? `${act} · ${b.name}` : b.name };
  }), [beats, index]);
  const timed = required.some(isBeat) || !!asString(dialogue.beat) || !!asString(dialogue.until);
  const closed = availability(dialogue, now, place, (beat) => {
    const seen = new Set<string>();
    for (let up = asString(index.byId.get(now)?.parent); up && !seen.has(up); up = asString(index.byId.get(up)?.parent)) {
      if (up === beat) return true;
      seen.add(up);
    }
    return false;
  });
  const saidKeys = new Set(sim.said.map((s) => s.key));
  const saidCount = tree.order.filter((t) => saidKeys.has(t.row.key)).length;
  const tick = (id: string, on: boolean) => onSim({ ...sim, have: on ? [...sim.have, id] : sim.have.filter((x) => x !== id) });

  return (
    <section className="dlg-panel" aria-label="Try it">
      <header className="row">
        <span className="title">Try it</span>
        <span className="meta">{saidCount} of {tree.order.length} said</span>
        <span className="spacer" />
        <Button variant="ghost" size="sm" icon="RotateCcw" disabled={!sim.said.length && !sim.have.length && sim.beat === null} onClick={() => onSim(NEW_SIM)}>Reset</Button>
        <IconButton icon="X" size="sm" label="Close" onClick={onClose} />
      </header>

      {timed && points.length > 0 && (
        <div className="stack gap-1">
          <span className="label">Point in the story</span>
          <Select size="sm" label="Point in the story" value={now} placeholder="Not set" options={points} onChange={(beat) => onSim({ ...sim, beat })} />
        </div>
      )}
      {held.length > 0 && (
        <div className="stack gap-1">
          <span className="label">The player has</span>
          <div className="dlg-held">
            {held.map((g) => (
              <div key={g.type} role="group" aria-label={g.label}>
                <span className="meta">{g.label}</span>
                {g.ids.map((id) => <Tick key={id} id={id} on={sim.have.includes(id)} onChange={(on) => tick(id, on)} />)}
              </div>
            ))}
          </div>
        </div>
      )}

      {turns > 0 && (
        <ol className="dlg-turns">
          {sim.said.map((s, i) => { const twig = tree.byKey.get(s.key); return twig && <Turn key={i} said={s} twig={twig} />; })}
        </ol>
      )}

      <div className="stack gap-1" ref={last}>
        {closed ? (
          <p className="dlg-closed">
            {closed === 'early' ? 'Not available yet. Opens at' : 'No longer available. Ended after'}{' '}
            <EntityChip id={asString(closed === 'early' ? dialogue.beat : dialogue.until || dialogue.beat)} />
          </p>
        ) : (
          <>
            <span className="label">{standing.open.length ? 'The player can' : tree.order.length ? 'Nothing left to say' : 'No exchanges yet'}</span>
            {standing.open.map((twig) => (
              <button key={twig.row.key} type="button" className="dlg-option" onClick={() => onSim(say(sim, twig))}>
                <PlayerSide twig={twig} />
                {saidKeys.has(twig.row.key) && <span className="dlg-state">Said</span>}
              </button>
            ))}
            {standing.locked.length > 0 && <span className="label dlg-locked-label">Locked</span>}
            {standing.locked.map(({ twig, missing }) => (
              <div key={twig.row.key} className="dlg-locked">
                <PlayerSide twig={twig} />
                <div className="dlg-run"><span className="dlg-run-label"><Icon name="Lock" size="sm" />Needs</span>{missing.map((id) => <EntityChip key={id} id={id} outline />)}</div>
              </div>
            ))}
          </>
        )}
      </div>
    </section>
  );
}
