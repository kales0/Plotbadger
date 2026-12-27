// Everything known about one fact, read first and edited by clicking: what it stands on and holds up,
// then the rest of the entry.

import { useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import type { Link } from '../../../shared/types.ts';
import { IN_DOCK_HEAD } from '../../canvas/Dock.tsx';
import { ConnectionList, connectionGroups, EntityChip, EntityPicker, EntitySheet, LinksEditor, MarkdownEditor, PickContext, quickCreate, usePickListed } from '../../entity/index.ts';
import { patchEntity, useBadger, useIndex } from '../../lib/store.ts';
import { isEmpty } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import type { TriggerProps } from '../../ui/index.ts';
import { addFoundation, addTension, removeFoundation, removeTension } from './loreModel.ts';
import type { Fact } from './loreModel.ts';

const OMIT = ['name', 'summary', 'certainty', 'dependsOn', 'contradicts', 'connections'];
/** Under the map the head of the dock has the flag and the menu as well. */
const DOCK_OMIT = [...OMIT, ...IN_DOCK_HEAD];

const add = (label: string) => (p: TriggerProps) => <button type="button" className="lore-add" {...p}><Icon name="Plus" size="sm" />{label}</button>;

function Line({ label, children }: { label: string; children: ReactNode }) {
  return <div className="lore-line"><span className="meta lore-line-label">{label}</span><div className="row wrap gap-1 grow">{children}</div></div>;
}

export interface FactSheetProps {
  fact: Fact;
  /** Go to another fact within the view. */
  onPick: (id: string) => void;
  /** A fact was created from here. */
  onCreated: (id: string) => void;
  /** Open under the map: the fact itself leads, and with room for it what it is tied to stands beside the text. */
  inDock?: boolean;
}

export function FactSheet({ fact, onPick, onCreated, inDock }: FactSheetProps) {
  const { id, e } = fact;
  const index = useIndex();
  const connections = useMemo(() => connectionGroups(id, index), [id, index]);
  // A name in the text of the fact: another fact is shown where this page shows facts, an entry listed under the text
  // opens there, and anything else is shown on its own page.
  const { pick: pickListed, reveal } = usePickListed(connections);
  const pick = useCallback((other: string) => {
    if (other === id) return;
    if (useBadger.getState().entities[other]?.type === 'lore') onPick(other); else pickListed(other);
  }, [id, onPick, pickListed]);
  const notFoundation = useMemo(() => [id, ...fact.restsOn], [id, fact.restsOn]);
  const notTension = useMemo(() => [id, ...fact.tensions], [id, fact.tensions]);
  const why = (on: string) => fact.weak.find((w) => w.id === on)?.why;
  const follow = async () => {
    const made = await quickCreate('lore', { dependsOn: [id], ...(fact.category ? { category: fact.category } : {}) });
    if (made) onCreated(made.id);
  };
  const ties = (
    <>
      {(fact.restsOn.length > 0 || fact.supports.length > 0 || fact.tensions.length > 0) && (
        <div className="lore-lines">
          {fact.restsOn.length > 0 && (
            <Line label="Rests on">
              {fact.restsOn.map((x) => (
                <span key={x} className="row gap-1">
                  <EntityChip id={x} onClick={() => onPick(x)} onRemove={() => removeFoundation(id, x)} />
                  {why(x) && <span className="lore-why meta"><Icon name="TriangleAlert" size="sm" />{why(x)}</span>}
                </span>
              ))}
            </Line>
          )}
          {fact.supports.length > 0 && <Line label="Holds up">{fact.supports.map((x) => <EntityChip key={x} id={x} onClick={() => onPick(x)} />)}</Line>}
          {fact.tensions.length > 0 && <Line label="In tension with">{fact.tensions.map((x) => <EntityChip key={x} id={x} onClick={() => onPick(x)} onRemove={() => removeTension(id, x)} />)}</Line>}
        </div>
      )}
      <div className="row wrap gap-1">
        <EntityPicker to={['lore']} value={[]} exclude={notFoundation} onChange={(ids) => { if (ids[0]) addFoundation(id, ids[0]); }} trigger={add('Rests on')} />
        <button type="button" className="lore-add" onClick={() => { void follow(); }}><Icon name="Plus" size="sm" />Follows from this</button>
        <EntityPicker to={['lore']} value={[]} exclude={notTension} onChange={(ids) => { if (ids[0]) addTension(id, ids[0]); }} trigger={add('In tension with')} />
        <EntityPicker to="any" value={[]} exclude={notFoundation} trigger={add('Link')}
          onChange={(ids) => { if (ids[0]) void patchEntity(id, { links: [...(e.links ?? []), { to: ids[0], rel: 'related to' }] }).catch(() => undefined); }} />
      </div>
    </>
  );
  const linked = (!isEmpty(e.links) || connections.length > 0) && (
    <div className="lore-lines">
      {!isEmpty(e.links) && <LinksEditor value={e.links} entityId={id} onChange={(links: Link[]) => patchEntity(id, { links: links.length ? links : null })} />}
      {connections.length > 0 && <ConnectionList groups={connections} of={id} reveal={reveal} />}
    </div>
  );
  return (
    <PickContext.Provider value={pick}>
      {inDock ? (
        <div className="lore-sheet cv-dock-cols">
          <div className="cv-dock-part">
            <MarkdownEditor label="The fact" value={e.summary} placeholder="Write the fact" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
            <EntitySheet id={id} omit={DOCK_OMIT} dense />
          </div>
          <div className="cv-dock-part">{ties}{linked}</div>
        </div>
      ) : (
        <div className="lore-sheet">
          {ties}
          <EntitySheet id={id} omit={OMIT} dense />
          {linked}
        </div>
      )}
    </PickContext.Provider>
  );
}
