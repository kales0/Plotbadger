// References shown as plain chips that change in place: click a chip to pick something else.

import { useMemo, useState } from 'react';
import type { CollectionKey } from '../../../shared/types.ts';
import { EntityChip, EntityPicker, EntityPickerPanel } from '../../entity/index.ts';
import { openEntity } from '../../lib/router.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { Button, Icon, IconButton, Popover } from '../../ui/index.ts';

/** One reference. Empty: a small "+ <add>" pill. Filled: the chip; clicking it opens the picker. */
export function RefChip({ to, value, onChange, add }: { to: CollectionKey[]; value: unknown; onChange: (id: string | undefined) => void; add: string }) {
  const id = asString(value);
  const [open, setOpen] = useState(false);
  const [box, setBox] = useState<HTMLSpanElement | null>(null);
  const picked = useMemo(() => (id ? [id] : []), [id]);
  const close = () => setOpen(false);
  return (
    <span className="dlg-ref" ref={setBox}>
      {id
        ? <EntityChip id={id} onClick={() => setOpen(!open)} onRemove={() => onChange(undefined)} />
        : <button type="button" className="ui-optsel is-empty" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(!open)}><Icon name="Plus" size="sm" /><span>{add}</span></button>}
      <Popover open={open} onClose={close} anchor={box} width="22rem" label={add}>
        <EntityPickerPanel to={to} value={picked} onChange={(ids) => onChange(ids[0])} onClose={close} />
        {id && <div className="dlg-ref-foot"><Button variant="ghost" size="sm" icon="PanelRight" onClick={() => { close(); openEntity(id); }}>Open in panel</Button></div>}
      </Popover>
    </span>
  );
}

/** A labelled run of references. Chips open the entry; removing and adding appear while `active`. */
export function RefRun({ label, icon, to, value, active, onChange }: {
  label: string; icon: string; to: CollectionKey[]; value: unknown; active: boolean; onChange: (ids: string[]) => void;
}) {
  const ids = [...new Set(asStrings(value))];
  if (!ids.length) return null;
  return (
    <div className="dlg-run">
      <span className="dlg-run-label"><Icon name={icon} size="sm" />{label}</span>
      {ids.map((id) => <EntityChip key={id} id={id} onRemove={active ? () => onChange(ids.filter((x) => x !== id)) : undefined} />)}
      {active && (
        <EntityPicker multi to={to} value={ids} onChange={onChange} trigger={(p) => <IconButton icon="Plus" size="sm" label={`Add to "${label}"`} {...p} />} />
      )}
    </div>
  );
}
