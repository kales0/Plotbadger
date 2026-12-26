// The selected entry, readable and editable under the timeline: what led to it, the entry itself, what it leads to.

import { useMemo, useRef } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { EntityChip, EntityPicker, EntitySheet, FieldNotes, MarkdownEditor, ReviewBanner, Slide } from '../../entity/index.ts';
import { patchEntity, useEntity, useIndex } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { IconButton, IconTile } from '../../ui/index.ts';
import { addCause, openInPanel, removeCause, setLearnedIn } from './edits.ts';

function Side({ label, ids, to, exclude, onAdd, onRemove }: { label: string; ids: string[]; to: CollectionKey[]; exclude: string; onAdd: (id: string) => void; onRemove: (id: string) => void }) {
  return (
    <div className="tl-dock-side">
      <div className="row gap-1">
        <span className="label">{label}</span>
        <EntityPicker to={to} value={[]} exclude={[exclude, ...ids]} allowCreate={false} onChange={([id]) => { if (id) onAdd(id); }} trigger={(p) => <IconButton icon="Plus" size="sm" label={`${label}: add`} {...p} />} />
      </div>
      {ids.map((id) => <EntityChip key={id} id={id} onRemove={() => onRemove(id)} />)}
    </div>
  );
}

// The name is the panel's title, `causes` is the "Leads to" column, and what an agent changed is said above.
const OMIT = ['name', 'causes', 'review'];

function Selected({ id, onClose }: { id: string; onClose: () => void }) {
  const e = useEntity(id);
  const index = useIndex();
  const from = useMemo(() => [...new Set((index.in.get(id) ?? []).filter((x) => x.field === 'causes').map((x) => x.from))], [index, id]);
  const learned = useMemo(() => [...new Set((index.in.get(id) ?? []).filter((x) => x.field === 'learnedIn').map((x) => x.from))], [index, id]);
  if (!e) return null;
  const def = COLLECTION_BY_KEY[e.type];
  let right: ReactNode;
  if (e.type === 'events') right = <Side label="Leads to" ids={asStrings(e.causes)} to={['events', 'beats']} exclude={id} onAdd={(x) => addCause(id, x)} onRemove={(x) => removeCause(id, x)} />;
  else right = <Side label="Player learns here" ids={learned} to={['events']} exclude={id} onAdd={(x) => setLearnedIn(x, id)} onRemove={(x) => setLearnedIn(x, null)} />;
  return (
    <section className="tl-dock" aria-label={asString(e.name) || id}>
      <header className="row tl-dock-head">
        <IconTile icon={def.icon} hue={def.hue} size="sm" />
        <div className="grow"><MarkdownEditor singleLine value={e.name} className="title" label="Name" placeholder="Name" onChange={(name) => (name.trim() ? patchEntity(id, { name: name.trim() }) : undefined)} /></div>
        <IconButton icon="PanelRight" label="Open in panel" onClick={() => openInPanel(id)} />
        <IconButton icon="X" label="Close" onClick={onClose} />
      </header>
      <div className="tl-dock-body">
        <Side label="Follows from" ids={from} to={['events']} exclude={id} onAdd={(x) => addCause(x, id)} onRemove={(x) => removeCause(x, id)} />
        <div className="tl-dock-main stack"><ReviewBanner id={id} /><FieldNotes id={id} keys={OMIT} /><EntitySheet id={id} omit={OMIT} dense /></div>
        {right}
      </div>
    </section>
  );
}

export function Dock({ id, onClose }: { id: string | null; onClose: () => void }) {
  // Keep showing the last entry while the dock slides shut.
  const last = useRef(id);
  if (id) last.current = id;
  return <Slide open={!!id} className="tl-dock-slide">{last.current && <Selected key={last.current} id={last.current} onClose={onClose} />}</Slide>;
}
