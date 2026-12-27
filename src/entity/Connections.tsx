// What an entry is connected to, written out: each connected entry with how it is connected and what it says.
// EntitySheet shows these rows and a row opens into an EntitySheet, so the two files import each other; both only
// use the other while rendering.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { showEntry } from '../lib/home.ts';
import { useEntity, useIndex } from '../lib/store.ts';
import { asString, cx } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { ChangeChip, EntityChip } from './EntityChip.tsx';
import { EntitySheet } from './EntitySheet.tsx';
import type { PickEntry } from './inPlace.ts';
import { usePlainText } from './Markdown.tsx';
import { connectionGroups } from './relations.ts';
import type { ConnectionGroup } from './relations.ts';
import { Slide } from './Slide.tsx';

/** How many entries of one collection are listed before "Show more". */
const FIRST = 12;
/** The row itself shows the name. */
const ON_ROW = ['name'];

/** Asks for one row to be opened and brought into view. `n` goes up with every asking, so the same row can be asked for again. */
export interface Reveal { id: string; n: number }

const ConnectionRow = memo(function ConnectionRow({ id, how, of, alone, reveal }: {
  id: string; how: string; of?: string;
  /** The only one of its collection: the row says which collection, as no heading does. */
  alone?: boolean;
  /** Set on the row that is asked for; see Reveal. */
  reveal?: number;
}) {
  const e = useEntity(id);
  const summary = usePlainText(e?.summary);
  const [open, setOpen] = useState(false);
  const toggle = useCallback(() => setOpen((was) => !was), []);
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => {
    if (!reveal) return;
    setOpen(true);
    row.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [reveal]);
  if (!e) return null;
  const name = asString(e.name) || id;
  const def = COLLECTION_BY_KEY[e.type];
  return (
    <li className="conn-row" ref={row}>
      {of && <button type="button" className="conn-twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`} onClick={toggle}><Icon name="ChevronRight" size="sm" /></button>}
      <div className="conn-main">
        <div className="conn-line">
          {alone && def && <span className="conn-kind label" data-hue={def.hue}><Icon name={def.icon} size="sm" />{def.singular}</span>}
          {/* Where the row opens in place, its name opens it as well, so reading on never covers the list with the panel. */}
          <EntityChip id={id} noIcon onClick={of ? toggle : undefined} />
          <ChangeChip id={id} counted={false} /><span className="meta">{how}</span>
        </div>
        {!open && summary && <p className="conn-text clamp-2">{summary}</p>}
        {of && <Slide open={open}><div className="conn-sheet"><EntitySheet id={id} from={of} omit={ON_ROW} dense /></div></Slide>}
      </div>
    </li>
  );
});

/** One collection's worth of connected entries. */
function ConnectionRows({ group, of, reveal }: { group: ConnectionGroup; of?: string; reveal?: Reveal }) {
  const [all, setAll] = useState(false);
  const def = COLLECTION_BY_KEY[group.type];
  const { items } = group;
  // A row that is asked for may be among those not listed yet.
  useEffect(() => {
    if (reveal && items.findIndex((c) => c.id === reveal.id) >= FIRST) setAll(true);
  }, [reveal, items]);
  const shown = all ? items : items.slice(0, FIRST);
  // A single entry needs no heading line of its own: its row carries the name of the collection.
  const alone = items.length === 1;
  return (
    <section className={cx('conn-group', alone && 'is-one')}>
      {!alone && <h4 className="conn-head label" data-hue={def.hue}><Icon name={def.icon} size="sm" />{def.plural}<span className="faint">{items.length}</span></h4>}
      <ul className="conn-list">{shown.map((c) => <ConnectionRow key={c.id} id={c.id} how={c.phrases.join(', ')} of={of} alone={alone} reveal={reveal?.id === c.id ? reveal.n : undefined} />)}</ul>
      {shown.length < items.length && <Button variant="ghost" size="sm" className="ent-add conn-more" onClick={() => setAll(true)}>Show {items.length - shown.length} more</Button>}
    </section>
  );
}

/** The lines a collection takes in the list, for sharing the collections out. */
const linesOf = (group: ConnectionGroup): number => Math.min(group.items.length, FIRST) + (group.items.length > 1 ? 1 : 0);

/**
 * The collections as two stacks, for where there is room for them side by side: the first ones on the left and
 * the rest on the right, cut where the two come out most alike in length. A collection is never cut in two, and
 * the cut only depends on what is listed, so nothing changes sides when a row is opened.
 */
function twoStacks(groups: ConnectionGroup[]): ConnectionGroup[][] {
  if (groups.length < 2) return [groups];
  const total = groups.reduce((n, g) => n + linesOf(g), 0);
  let cut = 1;
  let best = Infinity;
  let left = 0;
  for (let i = 1; i < groups.length; i++) {
    left += linesOf(groups[i - 1]);
    const apart = Math.abs(total - 2 * left);
    // Of two equally good cuts the later one, which leaves the left stack the longer.
    if (apart <= best) { best = apart; cut = i; }
  }
  return [groups.slice(0, cut), groups.slice(cut)];
}

/**
 * Connected entries stacked by collection, each with how it is connected in plain words and its summary.
 * `of`: the entry they are connected to. With it, each row opens in place into its own sheet, by its arrow or its name.
 * `reveal`: opens one row and scrolls to it.
 */
export function ConnectionList({ groups, of, reveal }: { groups: ConnectionGroup[]; of?: string; reveal?: Reveal | null }) {
  const stacks = useMemo(() => twoStacks(groups), [groups]);
  return (
    <div className={cx('conn', stacks.length > 1 && 'is-two')}>
      {stacks.map((stack, i) => (
        <div key={i} className="conn-col">
          {stack.map((g) => <ConnectionRows key={g.type} group={g} of={of} reveal={reveal && g.items.some((c) => c.id === reveal.id) ? reveal : undefined} />)}
        </div>
      ))}
    </div>
  );
}

/**
 * For a host that leaves the connections out of its sheet and lists them itself: what a click on another entry's name
 * does there. A listed entry opens in the list, which takes `reveal`; any other goes to `elsewhere`, or to its own page.
 */
export function usePickListed(groups: ConnectionGroup[], elsewhere?: PickEntry): { pick: PickEntry; reveal: Reveal | null } {
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const listed = useMemo(() => new Set(groups.flatMap((g) => g.items.map((c) => c.id))), [groups]);
  const pick = useCallback((id: string) => {
    if (listed.has(id)) setReveal((was) => ({ id, n: (was?.n ?? 0) + 1 }));
    else (elsewhere ?? showEntry)(id);
  }, [listed, elsewhere]);
  // Asked once: a row that comes back later, after the data changed, must not open and scroll by itself.
  useEffect(() => {
    if (!reveal) return;
    const t = setTimeout(() => setReveal(null), 600);
    return () => clearTimeout(t);
  }, [reveal]);
  return { pick, reveal };
}

/** Everything connected to an entity, read-only, grouped by collection. showOutgoing={false} keeps only what points here. */
export function Backlinks({ id, showOutgoing = true }: { id: string; showOutgoing?: boolean }) {
  const index = useIndex();
  const groups = useMemo(() => connectionGroups(id, index, { incomingOnly: !showOutgoing }), [index, id, showOutgoing]);
  return groups.length ? <ConnectionList groups={groups} of={id} /> : <p className="meta">Nothing is connected to this yet.</p>;
}
