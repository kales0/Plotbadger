// "Link to…": choose how, then choose what. Adds a free link to the entry.

import { useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { LINK_RELS } from '../../../shared/schema.ts';
import { EntityPickerPanel } from '../../entity/index.ts';
import { useEntity } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { Popover, TextInput, usePopover } from '../../ui/index.ts';
import type { TriggerProps } from '../../ui/index.ts';
import { addLink } from './ties.ts';

function LinkPanel({ from, onDone }: { from: string; onDone: () => void }) {
  const entity = useEntity(from);
  const [rel, setRel] = useState('related to');
  const exclude = useMemo(() => [from], [from]);
  const custom = LINK_RELS.includes(rel) ? '' : rel;
  return (
    <div className="gr-link">
      <p className="gr-link-say"><span className="strong">{asString(entity?.name) || from}</span> {rel.trim() || 'related to'} …</p>
      <div className="row wrap gap-1" role="radiogroup" aria-label="Relation">
        {LINK_RELS.map((r) => <button key={r} type="button" role="radio" aria-checked={r === rel} className="gr-pick" onClick={() => setRel(r)}>{r}</button>)}
      </div>
      <TextInput value={custom} onChange={setRel} placeholder="Other relation" aria-label="Other relation" />
      <EntityPickerPanel to="any" value={[]} exclude={exclude} onChange={(ids) => { if (ids[0]) addLink(from, ids[0], rel); }} onClose={onDone} />
    </div>
  );
}

export function LinkTo({ from, trigger }: { from: string; trigger: (props: TriggerProps) => ReactNode }) {
  const pop = usePopover();
  return (
    <>
      {trigger(pop.trigger)}
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="25rem" label="Link to another entry">
        <LinkPanel from={from} onDone={pop.close} />
      </Popover>
    </>
  );
}
