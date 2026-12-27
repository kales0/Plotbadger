// Everything the player can never get, solve, say or enter, with the reason.

import { useDeferredValue, useMemo, useState } from 'react';
import type { PlayFinding, Playthrough } from '../../../shared/playthrough.ts';
import type { Hue } from '../../../shared/types.ts';
import { useIndex } from '../../lib/store.ts';
import { usePref } from '../../lib/prefs.ts';
import { asStrings } from '../../lib/util.ts';
import { Button, EmptyState, SearchInput, Section, Toolbar } from '../../ui/index.ts';
import { nameOf } from './data.ts';
import { EntryRow, ExpandAll, FilterMenu, useOpenSet } from './Entry.tsx';

const KINDS: { kind: PlayFinding['kind']; title: string; icon: string; hue: Hue }[] = [
  { kind: 'item', title: 'Key items', icon: 'Package', hue: 'butter' },
  { kind: 'clue', title: 'Key intel', icon: 'Search', hue: 'coral' },
  { kind: 'puzzle', title: 'Puzzles', icon: 'Puzzle', hue: 'sky' },
  { kind: 'exchange', title: 'Exchanges', icon: 'MessagesSquare', hue: 'teal' },
  { kind: 'location', title: 'Places', icon: 'MapPin', hue: 'mint' },
];
const OPTIONS = KINDS.map((k) => ({ value: k.kind, label: k.title, hue: k.hue }));
const NO_KINDS: string[] = [];

export function Unreachable({ play }: { play: Playthrough }) {
  const index = useIndex();
  const open = useOpenSet('play.never.open');
  const [saved, setKinds] = usePref<string[]>('play.never.kinds', NO_KINDS);
  const kinds = asStrings(saved);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search).trim().toLowerCase();
  const shown = useMemo(() => play.never.filter((f) => (!kinds.length || kinds.includes(f.kind))
    && (!query || `${nameOf(index, f.id)} ${f.label ?? ''} ${f.reason}`.toLowerCase().includes(query))), [play, index, query, kinds.join()]);
  if (!play.never.length) return <EmptyState icon="CircleCheck" hue="mint" title="Nothing is unreachable" />;
  return (
    <div className="view-body">
      <div className="play-never">
        <Toolbar>
          <SearchInput value={search} onChange={setSearch} placeholder="Search" />
          <FilterMenu label="Kind" options={OPTIONS} value={kinds} onChange={setKinds} />
          {(query || kinds.length > 0) && <Button size="sm" variant="ghost" icon="X" onClick={() => { setSearch(''); setKinds([]); }}>Clear</Button>}
          <span className="spacer" />
          <ExpandAll keys={[...new Set(shown.map((f) => f.id))]} open={open} />
        </Toolbar>
        {!shown.length && <p className="meta">Nothing matches.</p>}
        {KINDS.map((k) => {
          const list = shown.filter((f) => f.kind === k.kind);
          if (!list.length) return null;
          return (
            <Section key={k.kind} className="play-section" title={k.title} icon={k.icon} hue={k.hue} count={list.length} collapsible prefKey={`play.never.${k.kind}`}>
              {[...new Set(list.map((f) => f.id))].map((id) => {
                const mine = list.filter((f) => f.id === id);
                return (
                  <EntryRow key={id} id={id} open={open.has(id)} onToggle={() => open.toggle(id)} note={k.kind === 'exchange' ? undefined : mine[0].reason}>
                    {k.kind === 'exchange' && <ul className="en-under play-says">{mine.map((f) => <li key={f.exchange} className="play-never-say"><span>{f.label || `Exchange ${(f.exchange ?? 0) + 1}`}</span> <span className="meta">{f.reason}</span></li>)}</ul>}
                  </EntryRow>
                );
              })}
            </Section>
          );
        })}
      </div>
    </div>
  );
}
