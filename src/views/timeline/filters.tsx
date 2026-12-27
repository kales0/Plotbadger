// Filter controls shared by the timeline and the inspiration view.

import type { ReactNode } from 'react';
import type { CollectionKey, Hue } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import { EntityChip, EntityPicker } from '../../entity/index.ts';
import { Badge, Button, Chip, Menu, SearchInput, Select, Toggle, Toolbar } from '../../ui/index.ts';
import { cx } from '../../lib/util.ts';
import { NO_FILTERS } from './model.ts';
import type { Filters, Track } from './model.ts';

export interface FilterOption { value: string; label: string; hue?: Hue }

/** Dropdown with tick marks; several values can be on at once. */
export function FilterMenu({ label, options, value, onChange }: { label: string; options: FilterOption[]; value: string[]; onChange: (value: string[]) => void }) {
  if (!options.length) return null;
  return (
    <Menu
      label={`Filter by ${label.toLowerCase()}`}
      items={[
        ...options.map((o) => ({
          label: <Chip hue={o.hue ?? 'slate'}>{o.label}</Chip>, checked: value.includes(o.value), keepOpen: true,
          onSelect: () => onChange(value.includes(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value]),
        })),
        ...(value.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => onChange([]) }] : []),
      ]}
      trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>{label}{value.length > 0 && <> <Badge solid>{value.length}</Badge></>}</Button>}
    />
  );
}

/** Filter by chosen entries. The chosen ones stay visible as chips beside the button. */
export function EntityFilter({ label, to, value, onChange }: { label: string; to: CollectionKey[] | 'any'; value: string[]; onChange: (ids: string[]) => void }) {
  return (
    <span className="row wrap gap-1">
      <EntityPicker multi to={to} value={value} onChange={onChange} allowCreate={false} placeholder="Search…"
        trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>{label}</Button>} />
      {value.map((id) => <EntityChip key={id} id={id} onRemove={() => onChange(value.filter((x) => x !== id))} />)}
    </span>
  );
}

const LEARNED = [{ value: 'yes', label: 'Learned by the player' }, { value: 'no', label: 'Never learned' }];

export function TimelineFilters({ filters, onChange, search, onSearch, tracks, hasCut, count, lead, children }: {
  filters: Filters; onChange: (f: Filters) => void; search: string; onSearch: (q: string) => void;
  tracks: Track[]; hasCut: boolean; count: string;
  /** Comes first in the row: the choice between the two orders. */
  lead?: ReactNode; children?: ReactNode;
}) {
  const set = (patch: Partial<Filters>) => onChange({ ...filters, ...patch });
  const active = !!search || filters.hidden.length + filters.people.length + filters.places.length + filters.status.length > 0 || !!filters.learned;
  return (
    <Toolbar>
      {lead}
      <SearchInput value={search} onChange={onSearch} placeholder="Search events" />
      <span className="row gap-1" role="group" aria-label="Tracks">
        {tracks.map((t) => {
          const on = !filters.hidden.includes(t.key);
          return (
            <button key={t.key} type="button" className={cx('tl-track', on && 'is-on')} data-hue={t.hue} aria-pressed={on}
              onClick={() => set({ hidden: on ? [...filters.hidden, t.key] : filters.hidden.filter((x) => x !== t.key) })}>{t.label}</button>
          );
        })}
      </span>
      <EntityFilter label="Involves" to={['characters', 'factions']} value={filters.people} onChange={(people) => set({ people })} />
      <EntityFilter label="Where" to={['locations']} value={filters.places} onChange={(places) => set({ places })} />
      <FilterMenu label="Status" options={MATURITY} value={filters.status} onChange={(status) => set({ status })} />
      <Select size="sm" label="Learned by the player" placeholder="Learned or not" value={filters.learned} options={LEARNED} onChange={(v) => set({ learned: v === 'yes' || v === 'no' ? v : '' })} />
      {hasCut && <Toggle checked={filters.cut} onChange={(cut) => set({ cut })} label="Show cut" />}
      {active && <Button variant="ghost" size="sm" icon="X" onClick={() => { onSearch(''); onChange({ ...NO_FILTERS, cut: filters.cut }); }}>Clear</Button>}
      {/* One group that keeps to the right end, also when the row is too narrow and it goes to a second line. */}
      <span className="row wrap gap-2 tl-bar-end">
        <span className="meta">{count}</span>
        {children}
      </span>
    </Toolbar>
  );
}
