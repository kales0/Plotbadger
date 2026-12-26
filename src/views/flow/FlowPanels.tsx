// What goes in the header's second row: finding things in the story, and the branches in play.

import type { Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, MATURITY } from '../../../shared/schema.ts';
import type { CollectionKey } from '../../../shared/types.ts';
import { EntityPicker, EntityChip } from '../../entity/index.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { Badge, Button, Chip, Menu, SearchInput } from '../../ui/index.ts';
import { branchHue } from './model.ts';

const TRACEABLE: CollectionKey[] = ['characters', 'locations', 'items', 'puzzles', 'clues', 'secrets', 'themes'];

export interface FinderProps {
  search: string;
  onSearch: (text: string) => void;
  /** Enter in the search box: go to the next match. */
  onNext: () => void;
  /** How many beats are lit, out of how many. Undefined when nothing is being looked for. */
  found?: { hits: number; of: number };
  trace: string | null;
  onTrace: (id: string | null) => void;
  status: string[];
  onStatus: (status: string[]) => void;
  cutCount: number;
  showCut: boolean;
  onShowCut: (show: boolean) => void;
  onClear: () => void;
}

export function Finder(p: FinderProps) {
  return (
    <div className="flow-finder" role="group" aria-label="Find in the story">
      <SearchInput value={p.search} onChange={p.onSearch} placeholder="Search beats" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); p.onNext(); } }} />
      {p.trace
        ? <span className="row gap-1"><span className="meta">Highlighting</span><EntityChip id={p.trace} onRemove={() => p.onTrace(null)} /></span>
        : (
          <EntityPicker
            to={TRACEABLE} value={[]} allowCreate={false} onChange={(ids) => p.onTrace(ids[0] ?? null)}
            placeholder={`${COLLECTION_BY_KEY.characters.singular}, place, item, puzzle, secret…`}
            trigger={(t) => <Button size="sm" variant="ghost" iconEnd="ChevronDown" {...t}>Highlight</Button>}
          />
        )}
      <Menu
        label="Filter by status"
        items={[
          ...MATURITY.filter((m) => m.value !== 'cut' || p.showCut).map((m) => ({
            label: <Chip hue={m.hue}>{m.label}</Chip>, checked: p.status.includes(m.value), keepOpen: true,
            onSelect: () => p.onStatus(p.status.includes(m.value) ? p.status.filter((x) => x !== m.value) : [...p.status, m.value]),
          })),
          ...(p.status.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => p.onStatus([]) }] : []),
        ]}
        trigger={(t) => <Button size="sm" variant="ghost" iconEnd="ChevronDown" {...t}>Status{p.status.length > 0 && <> <Badge solid>{p.status.length}</Badge></>}</Button>}
      />
      {(p.cutCount > 0 || p.showCut) && (
        <Button size="sm" variant="ghost" icon={p.showCut ? 'Eye' : 'EyeOff'} aria-pressed={p.showCut} onClick={() => p.onShowCut(!p.showCut)}>
          {p.showCut ? 'Hide cut' : 'Show cut'} <Badge>{p.cutCount}</Badge>
        </Button>
      )}
      {p.found && (
        <>
          <span className="meta flow-found" aria-live="polite">{p.found.hits} of {p.found.of}</span>
          <Button size="sm" variant="ghost" icon="X" onClick={p.onClear}>Clear</Button>
        </>
      )}
    </div>
  );
}

/** Click a branch to dim what is not part of it. */
export function BranchPicker({ branches, active, onPick }: { branches: { branch: Entity; count: number }[]; active: string | null; onPick: (id: string | null) => void }) {
  return (
    <div className="flow-branches" role="group" aria-label="Branches">
      {branches.map(({ branch, count }) => (
        <button
          key={branch.id} type="button" className={cx('flow-branch', active === branch.id && 'is-active')} data-hue={branchHue(branch)}
          aria-pressed={active === branch.id} onClick={() => onPick(active === branch.id ? null : branch.id)}
        >
          <span className="flow-dot" data-hue={branchHue(branch)} />
          <span className="truncate">{asString(branch.name) || branch.id}</span>
          <span className="meta flow-branch-count">{plural(count, 'beat')}</span>
        </button>
      ))}
    </div>
  );
}
