// What a line means, and how to remove it. Opened by clicking a line.

import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { openEntity } from '../../lib/router.ts';
import { useEntity } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { Button, Icon, Popover } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { canRemove, fieldNameOf, removeEdge } from './ties.ts';
import type { Tie } from './ties.ts';

function Name({ id }: { id: string }) {
  const e = useEntity(id);
  const def = e && COLLECTION_BY_KEY[e.type];
  return <span className="gr-say-name" data-hue={def?.hue}><Icon name={def?.icon ?? 'Circle'} size="sm" />{asString(e?.name) || id}</span>;
}

export function TiePopover({ tie, anchor, onClose }: { tie: Tie | undefined; anchor: Anchor; onClose: () => void }) {
  return (
    <Popover open={!!tie} onClose={onClose} anchor={anchor} width="24rem" label="Connection">
      <div className="gr-tiepop">
        {tie?.edges.map((e) => (
          <div key={`${e.from}:${e.rel}:${e.via}:${e.field ?? ''}`} className="gr-say">
            <p><Name id={e.from} /> <span className="muted">{e.rel}</span> <Name id={e.to} />{e.note && e.note !== e.rel ? <span className="meta"> ({e.note})</span> : null}</p>
            {canRemove(e)
              ? <Button size="sm" variant="danger" icon="Unplug" onClick={() => { removeEdge(e); if (tie.edges.length === 1) onClose(); }}>Remove</Button>
              : <Button size="sm" icon="Pencil" onClick={() => { openEntity(e.from); onClose(); }}>{`Edit in ${fieldNameOf(e)}`}</Button>}
          </div>
        ))}
      </div>
    </Popover>
  );
}
