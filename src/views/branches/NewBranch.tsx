// The dialog behind "New branch" and "Fork".

import { useState } from 'react';
import type { Branch, Entity, Hue } from '../../../shared/types.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { EntityChip, EntityPicker } from '../../entity/index.ts';
import { createEntity } from '../../lib/store.ts';
import { cx } from '../../lib/util.ts';
import { Button, Field, Icon, Modal, Select, TextInput } from '../../ui/index.ts';
import { COLOURS } from './model.ts';

export function NewBranch({ parent, branches, index, onDone }: { parent: string; branches: Branch[]; index: BadgerIndex; onDone: (created: Entity | null) => void }) {
  const [name, setName] = useState('');
  const [from, setFrom] = useState(parent);
  const [beat, setBeat] = useState('');
  const [colour, setColour] = useState<Hue>(() => {
    const taken = index.byType.branches.map((b) => b.color);
    return (COLOURS.find((c) => !taken.includes(c.value)) ?? COLOURS[0]).value;
  });
  const [busy, setBusy] = useState(false);
  const source = branches.find((b) => b.id === from);

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      onDone(await createEntity('branches', { name: name.trim(), state: 'exploring', color: colour, ...(from ? { parent: from } : {}), ...(beat ? { forkBeat: beat } : {}) }));
    } catch { setBusy(false); /* the store has shown the error; keep the text */ }
  };

  return (
    <Modal open size="sm" title={parent && source ? `Fork "${source.name}"` : 'New branch'} icon="GitBranch" hue={colour} onClose={() => onDone(null)}
      footer={(
        <>
          <Button variant="ghost" onClick={() => onDone(null)}>Cancel</Button>
          <Button variant="primary" busy={busy} disabled={!name.trim()} onClick={() => { void submit(); }}>Create</Button>
        </>
      )}
    >
      <div className="stack">
        <Field label="Name"><TextInput autoFocus value={name} onChange={setName} onEnter={() => { void submit(); }} /></Field>
        {branches.length > 0 && (
          <Field label="Forked from"><Select value={from} onChange={setFrom} placeholder="The shared story" options={branches.map((b) => ({ value: b.id, label: b.name }))} /></Field>
        )}
        <div className="stack gap-1">
          <span className="label">Diverges after</span>
          <div className="row gap-1">
            {beat && <EntityChip id={beat} onClick={() => undefined} onRemove={() => setBeat('')} />}
            <EntityPicker to={['beats']} value={beat ? [beat] : []} allowCreate={false} placeholder="Search beats" onChange={(ids) => setBeat(ids[0] ?? '')}
              trigger={(p) => <button type="button" className="ui-optsel is-empty" {...p}><span>{beat ? 'Change' : 'Choose beat'}</span><Icon name="ChevronDown" size="sm" /></button>} />
          </div>
        </div>
        <div className="stack gap-1">
          <span className="label">Colour</span>
          <div className="row wrap gap-1" role="group" aria-label="Colour">
            {COLOURS.map((c) => <button key={c.value} type="button" className={cx('br-swatch', c.value === colour && 'is-on')} data-hue={c.value} aria-pressed={c.value === colour} aria-label={c.label} title={c.label} onClick={() => setColour(c.value)} />)}
          </div>
        </div>
      </div>
    </Modal>
  );
}
