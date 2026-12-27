// The dock under the canvas: what is decided about the selected beat, where it sits in the story,
// its cinematics, and the moments inside it.

import { useCallback, useMemo } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { DockEntryHead, IN_DOCK_HEAD } from '../../canvas/Dock.tsx';
import { EntitySheet } from '../../entity/EntitySheet.tsx';
import { EntityChip, PickContext, quickCreate, RefField, StatusSelect } from '../../entity/index.ts';
import { showEntry } from '../../lib/home.ts';
import { useBadger } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { CinematicNote } from '../../story/CinematicNote.tsx';
import { cinematicPreset, useBeatCinematics } from '../../story/cinematics.ts';
import { Button, OptionSelect } from '../../ui/index.ts';
import { EntryRow, useOpenSet } from '../walkthrough/Entry.tsx';
import { useFlowActions } from './context.ts';
import { save } from './edits.ts';
import { LINE_KINDS, WEIGHTS } from './model.ts';
import type { Line } from './model.ts';

/** Shown by the head of the dock, beside the text, or by the canvas above it. */
const OMIT = [...IN_DOCK_HEAD, 'status', 'act', 'weight', 'order', 'parent', 'next', 'story'];

function Threads({ label, lines, end }: { label: string; lines: Line[]; end: 'from' | 'to' }) {
  const flow = useFlowActions();
  if (!lines.length) return null;
  return (
    <div className="flow-fact">
      <span className="meta flow-part-label">{label}</span>
      <div className="flow-part-value row wrap gap-1">
        {lines.map((l) => (
          <span key={l.id} className="row gap-1">
            <EntityChip id={l[end]} onClick={() => flow.goTo(l[end])} />
            {l.kind !== 'then' && <span className="meta">{LINE_KINDS.find((k) => k.value === l.kind)?.label}</span>}
          </span>
        ))}
      </div>
    </div>
  );
}

/** What the camera does in this beat. Each one opens downward into everything about it. */
function BeatCinematics({ beatId }: { beatId: string }) {
  const cinematics = useBeatCinematics(beatId);
  const open = useOpenSet('flow.cinematics.open');
  const add = async () => {
    const made = await quickCreate('cinematics', cinematicPreset({ beat: beatId, trigger: 'beat-start' }));
    if (made) open.add([made.id]);
  };
  return (
    <div className="flow-part flow-cinematics">
      {cinematics.length > 0 && <span className="meta flow-part-label">Cinematics</span>}
      {cinematics.map((c) => <EntryRow key={c.id} id={c.id} open={open.has(c.id)} onToggle={() => open.toggle(c.id)} note={<CinematicNote id={c.id} at="beat" />} />)}
      <Button size="sm" variant="ghost" icon="Plus" onClick={() => { void add(); }}>Add a cinematic</Button>
    </div>
  );
}

export function BeatReader({ beat, lines, moments, onClose }: { beat: Entity; lines: Line[]; moments: Entity[]; onClose: () => void }) {
  const flow = useFlowActions();
  const { id } = beat;
  const cinematics = useBeatCinematics(id);
  // "Moments inside" and "Cinematics" beside the text say what these are.
  const listed = useMemo(() => [...moments, ...cinematics].map((x) => x.id), [moments, cinematics]);
  // A beat named in what is written here is on this canvas: go to it there. Anything else is shown on its own page.
  const pick = useCallback((other: string) => {
    if (useBadger.getState().entities[other]?.type === 'beats') flow.goTo(other); else showEntry(other);
  }, [flow]);
  return (
    <PickContext.Provider value={pick}>
      <DockEntryHead id={id} onClose={onClose}>
        <OptionSelect value={asString(beat.weight) || undefined} options={WEIGHTS} clearable={false} label="Weight" placeholder="Weight" onChange={(w) => save(id, { weight: w ?? null })} />
        <StatusSelect status={beat.status} onChange={(status) => save(id, { status })} />
        <RefField to={['acts']} value={beat.act} placeholder="Act" onChange={(act) => save(id, { act: act ?? null, pos: null })} />
      </DockEntryHead>
      {/* A new element for each beat, so the text of the next one starts at its top. */}
      <div className="cv-dock-body" key={id}>
        <div className="cv-dock-cols">
          <div className="cv-dock-part"><EntitySheet id={id} omit={OMIT} listed={listed} dense /></div>
          <div className="cv-dock-part">
            <div className="flow-facts">
              <Threads label="Comes from" lines={lines.filter((l) => l.to === id)} end="from" />
              <Threads label="Leads to" lines={lines.filter((l) => l.from === id)} end="to" />
            </div>
            <BeatCinematics beatId={id} />
            {moments.length > 0 && (
              <div className="flow-part">
                <span className="meta flow-part-label">Moments inside</span>
                <ol className="flow-moment-list">
                  {moments.map((m) => (
                    <li key={m.id}>
                      <button type="button" className="flow-moment" onClick={() => flow.enter(id, m.id)}>
                        <span className="strong">{asString(m.name) || m.id}</span>
                        {asString(m.summary) && <span className="muted">{asString(m.summary)}</span>}
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        </div>
      </div>
    </PickContext.Provider>
  );
}
