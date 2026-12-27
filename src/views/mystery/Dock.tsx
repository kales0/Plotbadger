// What opens under the board or the table: what the selected card says, and what it hangs together with.

import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { DockEntryHead, IN_DOCK_HEAD } from '../../canvas/Dock.tsx';
import { ConnectionList, connectionGroups, EntityChip, EntityPicker, EntitySheet, LinksEditor, PickContext, RefField, usePickListed } from '../../entity/index.ts';
import { patchEntity, useIndex } from '../../lib/store.ts';
import { asString, plural } from '../../lib/util.ts';
import { Button, IconButton } from '../../ui/index.ts';
import { addTo, fileSecret, removeFrom, setFound, setReveal } from './actions.ts';
import { Warnings } from './linkKit.tsx';
import { clueWarnings, secretWarnings } from './model.ts';
import type { Mystery } from './model.ts';

// The head of the dock has the name, the flag and the menu. The rest is shown beside the text, where it can also be added and removed.
const SECRET_OMIT = [...IN_DOCK_HEAD, 'revealBeat', 'connections'];
const CLUE_OMIT = [...IN_DOCK_HEAD, 'beat', 'connections'];
const BEAT_OMIT = [...IN_DOCK_HEAD, 'connections'];

function Links({ id, value }: { id: string; value: unknown }) {
  return <div><span className="doc-label">Links</span><LinksEditor key={id} value={value} entityId={id} onChange={(links) => patchEntity(id, { links: links.length ? links : null })} /></div>;
}

export function MysteryPanel({ id, m, nameOf, onClose, onAddClue, onPick }: {
  id: string; m: Mystery; nameOf: (id: string) => string; onClose: () => void; onAddClue: (secretId: string) => void;
  /** Selects the entry when it stands on the board or in the table above this dock, and says whether it did. */
  onPick: (id: string) => boolean;
}) {
  const secret = m.secrets.get(id);
  const clue = m.clues.get(id);
  // The sheet leaves its connections to the list beside it. A name clicked in this dock: what stands above the dock is
  // selected there, and the dock follows; a connection listed here opens in the list; anything else has its own page.
  const index = useIndex();
  const groups = useMemo(() => connectionGroups(id, index), [id, index]);
  const { pick: pickListed, reveal } = usePickListed(groups);
  const pick = useCallback((other: string) => { if (other !== id && !onPick(other)) pickListed(other); }, [id, onPick, pickListed]);
  const connections = groups.length > 0 && <div><span className="doc-label">Connections</span><ConnectionList key={id} groups={groups} of={id} reveal={reveal} /></div>;

  let kind = 'Beat';
  let omit = BEAT_OMIT;
  let facts: ReactNode = connections;
  if (secret) {
    kind = 'Secret';
    omit = SECRET_OMIT;
    facts = (
      <>
        <div>
          <span className="doc-label">{secret.direct.length ? `Pointed at by ${plural(secret.direct.length, 'clue')}` : 'Clues'}</span>
          <div><Warnings reasons={secretWarnings(secret)} /></div>
          <div className="row wrap gap-1">
            {secret.direct.map((c) => <EntityChip key={c} id={c} onRemove={() => removeFrom(c, 'pointsTo', id)} />)}
            <EntityPicker to={['clues']} value={[]} exclude={secret.direct} createPreset={{ pointsTo: [id] }} onChange={([c]) => { if (c) addTo(c, 'pointsTo', id); }}
              trigger={(p) => <IconButton icon="Link2" size="sm" label="Use an existing clue" {...p} />} />
            <Button size="sm" variant="ghost" icon="Plus" onClick={() => onAddClue(id)}>Clue</Button>
          </div>
        </div>
        <div className="row gap-2 wrap"><span className="doc-label">Comes out in</span><RefField to={['beats']} value={secret.out} placeholder="Choose beat…" onChange={(b) => setReveal(id, b ?? null)} /></div>
        <div className="row gap-2 wrap"><span className="doc-label">Case</span><RefField to={['cases']} value={secret.cases[0]} placeholder="Choose case…" onChange={(c) => fileSecret(id, c ?? null)} /></div>
        <Links id={id} value={secret.e.links} />
        {connections}
      </>
    );
  } else if (clue) {
    const uses = [...m.clues.values()].filter((c) => c.from.includes(id));
    kind = clue.level > 0 ? 'Deduction' : 'Clue';
    omit = CLUE_OMIT;
    facts = (
      <>
        <div className="row gap-2 wrap"><span className="doc-label">Available from</span><RefField to={['beats']} value={asString(clue.e.beat) || clue.foundIn} placeholder="Choose beat…" onChange={(b) => setFound(id, b ?? null)} /><Warnings reasons={clueWarnings(clue, nameOf)} /></div>
        {uses.length > 0 && <div><span className="doc-label">Leads to</span><div className="row wrap gap-1">{uses.map((c) => <EntityChip key={c.id} id={c.id} onRemove={() => removeFrom(c.id, 'derivedFrom', id)} />)}</div></div>}
        <Links id={id} value={clue.e.links} />
        {connections}
      </>
    );
  }
  const sheet = <EntitySheet key={id} id={id} omit={omit} />;
  return (
    <PickContext.Provider value={pick}>
      <DockEntryHead id={id} kind={kind} onClose={onClose} />
      {/* A new element for each entry, so the text of the next one starts at its top. */}
      <div className="cv-dock-body" key={id}>
        {facts
          ? <div className="cv-dock-cols"><div className="cv-dock-part">{sheet}</div><div className="mys-facts">{facts}</div></div>
          : sheet}
      </div>
    </PickContext.Provider>
  );
}
