// What still has to be settled, one kind of loose end per section, each with the thing to do about it.

import { Fragment, useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { EntityChip, ListEditor, RationaleEditor } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { focusRows, FocusSplit } from '../../shell/FocusControl.tsx';
import { Button, EmptyState, Icon, OptionSelect, Section } from '../../ui/index.ts';
import { FactRow } from './FactRow.tsx';
import { CERTAINTIES, isFirm, loreField, removeFoundation, removeTension, setField } from './loreModel.ts';
import type { Fact, Lore } from './loreModel.ts';

export interface OpenEnds { open: Fact[]; weak: Fact[]; unreasoned: Fact[]; endings: Fact[] }

export function openEnds(lore: Lore): OpenEnds {
  return {
    open: lore.facts.filter((f) => f.certainty === 'open'),
    weak: lore.facts.filter((f) => f.weak.length > 0),
    unreasoned: lore.facts.filter((f) => isFirm(f) && !f.reasoned),
    endings: lore.facts.filter((f) => !f.implications.length),
  };
}

/** The number on the tab. Missing implications are an invitation, not a problem, so they do not count. */
export const countOpenEnds = (lore: Lore): number => { const o = openEnds(lore); return lore.pairs.length + o.open.length + o.weak.length + o.unreasoned.length; };

const IMPLICATIONS = loreField('implications');

export function LoreWorklist({ lore }: { lore: Lore }) {
  const ends = useMemo(() => openEnds(lore), [lore]);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  // A row being written in stays put, although its first words already settle it.
  const [writing, setWriting] = useState<ReadonlySet<string>>(() => new Set());
  const hold = (key: string) => setWriting((s) => (s.has(key) ? s : new Set(s).add(key)));
  const release = (key: string) => setWriting((s) => { const n = new Set(s); n.delete(key); return n; });
  const toggle = useCallback((id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }), []);

  const focus = useViewFocus();
  const pairRank = ([a, b]: [Fact, Fact]) => Math.min(focus.rank(a.id), focus.rank(b.id));
  const pairs = focus.active ? [...lore.pairs].sort((x, y) => pairRank(x) - pairRank(y)) : lore.pairs;
  const cutPair = focus.active ? pairs.findIndex((p) => pairRank(p) === 2) : -1;
  const held = (list: Fact[], kind: string) => focus.sort([...list, ...lore.facts.filter((f) => writing.has(`${kind}:${f.id}`) && !list.includes(f))]
    .sort((a, b) => asString(a.e.name).localeCompare(asString(b.e.name))));
  const unreasoned = held(ends.unreasoned, 'why');
  const endings = held(ends.endings, 'then');

  const row = (f: Fact, kind: string, act?: ReactNode) => {
    const key = `${kind}:${f.id}`;
    return <FactRow key={key} fact={f} open={open.has(key)} onToggle={() => toggle(key)} onPick={showEntry} onCreated={openEntity} showCategory>{act}</FactRow>;
  };

  if (!lore.pairs.length && !ends.open.length && !ends.weak.length && !unreasoned.length && !endings.length) {
    return <div className="lore-scroll"><EmptyState icon="CircleCheck" hue="mint" title="Nothing left open" /></div>;
  }
  return (
    <div className="lore-scroll">
      <div className="lore-work">
        {lore.pairs.length > 0 && (
          <Section title="In tension" icon="Zap" hue="coral" count={lore.pairs.length} collapsible prefKey="lore.work.tension">
            {pairs.map(([a, b], i) => (
              <Fragment key={`${a.id}|${b.id}`}>
              {i > 0 && i === cutPair && <FocusSplit text={focus.rest} />}
              <div className="lore-pair">
                <div className="lore-rows">{row(a, `t:${b.id}`)}</div>
                <div className="lore-pair-mid"><span className="lore-clash"><Icon name="Zap" /></span><Button size="sm" icon="Unplug" onClick={() => removeTension(a.id, b.id)}>Resolved</Button></div>
                <div className="lore-rows">{row(b, `t:${a.id}`)}</div>
              </div>
              </Fragment>
            ))}
          </Section>
        )}
        {ends.open.length > 0 && (
          <Section title="Open questions" icon="CircleHelp" hue="lilac" count={ends.open.length} collapsible prefKey="lore.work.open">
            <div className="lore-rows">
              {focusRows(focus.sort(ends.open), focus, (f) => row(f, 'open', (
                <>
                  <Button size="sm" hue="mint" icon="Check" onClick={() => setField(f.id, 'certainty', 'established')}>Mark established</Button>
                  <Button size="sm" onClick={() => setField(f.id, 'certainty', 'proposed')}>Mark proposed</Button>
                </>
              )))}
            </div>
          </Section>
        )}
        {ends.weak.length > 0 && (
          <Section title="Resting on something not established" icon="TriangleAlert" hue="butter" count={ends.weak.length} collapsible prefKey="lore.work.weak">
            <div className="lore-rows">
              {focusRows(focus.sort(ends.weak), focus, (f) => row(f, 'weak', (
                <ul className="lore-weak">
                  {f.weak.map((w) => {
                    const base = lore.byId.get(w.id);
                    return (
                      <li key={w.id}>
                        <span className="meta">Rests on</span><EntityChip id={w.id} /><span className="meta">which {w.why}</span>
                        {base && <OptionSelect label={`Certainty of ${w.name}`} placeholder="Certainty…" value={base.certainty || undefined} options={CERTAINTIES} onChange={(v) => setField(w.id, 'certainty', v)} />}
                        <Button size="sm" variant="ghost" icon="Unplug" onClick={() => removeFoundation(f.id, w.id)}>Does not rest on it</Button>
                      </li>
                    );
                  })}
                </ul>
              )))}
            </div>
          </Section>
        )}
        {unreasoned.length > 0 && (
          <Section title="Firm, with no reasoning" icon="Sprout" hue="mint" count={unreasoned.length} collapsible prefKey="lore.work.why">
            <div className="lore-rows">
              {focusRows(unreasoned, focus, (f) => row(f, 'why', writing.has(`why:${f.id}`) ? (
                <div className="lore-write">
                  <RationaleEditor value={f.e.rationale} onChange={(r) => patchEntity(f.id, { rationale: r ?? null })} />
                  <Button size="sm" icon="Check" onClick={() => release(`why:${f.id}`)}>Done</Button>
                </div>
              ) : <Button size="sm" icon="Pencil" onClick={() => hold(`why:${f.id}`)}>Write the reasoning</Button>))}
            </div>
          </Section>
        )}
        {endings.length > 0 && (
          <Section title="What follows from this?" icon="ArrowRight" hue="sky" count={endings.length} collapsible defaultOpen={endings.length <= 8} prefKey="lore.work.then">
            <div className="lore-rows">
              {focusRows(endings, focus, (f) => row(f, 'then', (
                <div className="lore-write" onFocusCapture={() => hold(`then:${f.id}`)} onClickCapture={() => hold(`then:${f.id}`)}>
                  <ListEditor value={f.e.implications} label={IMPLICATIONS?.label ?? 'Implications'} placeholder={IMPLICATIONS?.help ?? 'Add an implication'} onChange={(v) => patchEntity(f.id, { implications: v.length ? v : null })} />
                </div>
              )))}
            </div>
          </Section>
        )}
      </div>
    </div>
  );
}
