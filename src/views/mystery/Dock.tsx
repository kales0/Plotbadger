// The panel beside the board: what the selected card says, and what it hangs together with.

import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { ConnectionList, connectionGroups, EntityChip, EntityPicker, EntitySheet, LinksEditor, PickContext, RefField, usePickListed } from '../../entity/index.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useIndex } from '../../lib/store.ts';
import { asString, plural } from '../../lib/util.ts';
import { Button, IconButton, SplitPane } from '../../ui/index.ts';
import { addTo, fileSecret, removeFrom, setFound, setReveal } from './actions.ts';
import { Warnings } from './linkKit.tsx';
import { clueWarnings, secretWarnings } from './model.ts';
import type { Mystery } from './model.ts';

/** Main content with a reading panel that appears when there is something to read. The main side never remounts. */
export function Dock({ prefKey, open, panel, children }: { prefKey: string; open: boolean; panel: ReactNode; children: ReactNode }) {
  return (
    <div className={open ? 'lnk-dock is-open' : 'lnk-dock'}>
      <SplitPane prefKey={prefKey} defaultWidth={26} min={20} max={48} panel={open ? panel : null}>{children}</SplitPane>
    </div>
  );
}

export function PanelBar({ id, kind, onClose, children }: { id: string; kind: string; onClose: () => void; children?: ReactNode }) {
  return (
    <div className="lnk-panel-bar">
      <span className="meta grow">{kind}</span>
      {children}
      <IconButton icon="PanelRight" size="sm" label="Open in panel" onClick={() => openEntity(id)} />
      <IconButton icon="X" size="sm" label="Close" onClick={onClose} />
    </div>
  );
}

// These are shown underneath, where they can also be added and removed.
const SECRET_OMIT = ['revealBeat', 'connections'];
const CLUE_OMIT = ['beat', 'connections'];
const BEAT_OMIT = ['connections'];

function Links({ id, value }: { id: string; value: unknown }) {
  return <div><span className="doc-label">Links</span><LinksEditor key={id} value={value} entityId={id} onChange={(links) => patchEntity(id, { links: links.length ? links : null })} /></div>;
}

export function MysteryPanel({ id, m, nameOf, onClose, onAddClue, onPick }: {
  id: string; m: Mystery; nameOf: (id: string) => string; onClose: () => void; onAddClue: (secretId: string) => void;
  /** Selects the entry when it stands on the board or in the table beside this panel, and says whether it did. */
  onPick: (id: string) => boolean;
}) {
  const secret = m.secrets.get(id);
  const clue = m.clues.get(id);
  // The sheet leaves its connections to the list under it. A name clicked in this panel: what stands beside the panel is
  // selected there, and the panel follows; a connection listed here opens in the list; anything else has its own page.
  const index = useIndex();
  const groups = useMemo(() => connectionGroups(id, index), [id, index]);
  const { pick: pickListed, reveal } = usePickListed(groups);
  const pick = useCallback((other: string) => { if (other !== id && !onPick(other)) pickListed(other); }, [id, onPick, pickListed]);
  const connections = groups.length > 0 && <div><span className="doc-label">Connections</span><ConnectionList key={id} groups={groups} of={id} reveal={reveal} /></div>;
  if (secret) {
    return (
      <PickContext.Provider value={pick}>
      <div className="lnk-panel">
        <PanelBar id={id} kind="Secret" onClose={onClose} />
        <EntitySheet key={id} id={id} omit={SECRET_OMIT} />
        <div className="mys-facts">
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
        </div>
      </div>
      </PickContext.Provider>
    );
  }
  if (clue) {
    const uses = [...m.clues.values()].filter((c) => c.from.includes(id));
    const warnings = clueWarnings(clue, nameOf);
    return (
      <PickContext.Provider value={pick}>
      <div className="lnk-panel">
        <PanelBar id={id} kind={clue.level > 0 ? 'Deduction' : 'Clue'} onClose={onClose} />
        <EntitySheet key={id} id={id} omit={CLUE_OMIT} />
        <div className="mys-facts">
          <div className="row gap-2 wrap"><span className="doc-label">Available from</span><RefField to={['beats']} value={asString(clue.e.beat) || clue.foundIn} placeholder="Choose beat…" onChange={(b) => setFound(id, b ?? null)} /><Warnings reasons={warnings} /></div>
          {uses.length > 0 && <div><span className="doc-label">Leads to</span><div className="row wrap gap-1">{uses.map((c) => <EntityChip key={c.id} id={c.id} onRemove={() => removeFrom(c.id, 'derivedFrom', id)} />)}</div></div>}
          <Links id={id} value={clue.e.links} />
          {connections}
        </div>
      </div>
      </PickContext.Provider>
    );
  }
  return (
    <PickContext.Provider value={pick}>
    <div className="lnk-panel">
      <PanelBar id={id} kind="Beat" onClose={onClose} />
      <EntitySheet key={id} id={id} omit={BEAT_OMIT} />
      {connections && <div className="mys-facts">{connections}</div>}
    </div>
    </PickContext.Provider>
  );
}
