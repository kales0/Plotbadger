// What an entry is connected to, written out: each connected entry with how it is connected and what it says.
// EntitySheet shows these rows and a row opens into an EntitySheet, so the two files import each other; both only
// use the other while rendering.

import { memo, useMemo, useState } from 'react';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { useEntity, useIndex } from '../lib/store.ts';
import { asString } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ChangeChip, EntityChip } from './EntityChip.tsx';
import { EntitySheet } from './EntitySheet.tsx';
import { usePlainText } from './Markdown.tsx';
import { connectionGroups } from './relations.ts';
import type { ConnectionGroup } from './relations.ts';
import { Slide } from './Slide.tsx';

/** How many entries of one collection are listed before "Show more". */
const FIRST = 12;
/** The row itself shows the name. */
const ON_ROW = ['name'];

const ConnectionRow = memo(function ConnectionRow({ id, how, of }: { id: string; how: string; of?: string }) {
  const e = useEntity(id);
  const summary = usePlainText(e?.summary);
  const [open, setOpen] = useState(false);
  if (!e) return null;
  const name = asString(e.name) || id;
  return (
    <li className="conn-row">
      {of && <button type="button" className="conn-twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`} onClick={() => setOpen(!open)}><Icon name="ChevronRight" size="sm" /></button>}
      <div className="conn-main">
        <div className="conn-line"><EntityChip id={id} noIcon /><ChangeChip id={id} counted={false} /><span className="meta">{how}</span></div>
        {!open && summary && <p className="conn-text clamp-2">{summary}</p>}
        {of && <Slide open={open}><div className="conn-sheet"><EntitySheet id={id} from={of} omit={ON_ROW} dense /></div></Slide>}
      </div>
    </li>
  );
});

/** One collection's worth of connected entries. */
function ConnectionRows({ group, of }: { group: ConnectionGroup; of?: string }) {
  const [all, setAll] = useState(false);
  const def = COLLECTION_BY_KEY[group.type];
  const { items } = group;
  const shown = all ? items : items.slice(0, FIRST);
  return (
    <section className="conn-group">
      <h4 className="conn-head label" data-hue={def.hue}><Icon name={def.icon} size="sm" />{items.length === 1 ? def.singular : def.plural}{items.length > 1 && <span className="faint">{items.length}</span>}</h4>
      <ul className="conn-list">{shown.map((c) => <ConnectionRow key={c.id} id={c.id} how={c.phrases.join(', ')} of={of} />)}</ul>
      {shown.length < items.length && <Button variant="ghost" size="sm" className="ent-add conn-more" onClick={() => setAll(true)}>Show {items.length - shown.length} more</Button>}
    </section>
  );
}

/**
 * Connected entries stacked by collection, each with how it is connected in plain words and its summary.
 * `of`: the entry they are connected to. With it, each row opens in place into its own sheet.
 */
export function ConnectionList({ groups, of }: { groups: ConnectionGroup[]; of?: string }) {
  return <div className="conn">{groups.map((g) => <ConnectionRows key={g.type} group={g} of={of} />)}</div>;
}

/** Everything connected to an entity, read-only, grouped by collection. showOutgoing={false} keeps only what points here. */
export function Backlinks({ id, showOutgoing = true }: { id: string; showOutgoing?: boolean }) {
  const index = useIndex();
  const groups = useMemo(() => connectionGroups(id, index, { incomingOnly: !showOutgoing }), [index, id, showOutgoing]);
  return groups.length ? <ConnectionList groups={groups} of={id} /> : <p className="meta">Nothing is connected to this yet.</p>;
}
