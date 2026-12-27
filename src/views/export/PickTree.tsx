// Choosing entries one by one: every collection as a collapsible list with checkboxes.

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { COLLECTIONS } from '../../../shared/schema.ts';
import type { CollectionDef } from '../../../shared/schema.ts';
import { EntityActions, ReviewDot, usePlainText } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Button, Icon, IconButton, IconTile, SearchInput, Select } from '../../ui/index.ts';
import { orderLines } from './build.ts';
import type { TreeLine } from './build.ts';
import type { SelectionState } from './useSelection.ts';

const DAY = 86_400_000;
const RECENT = [1, 3, 7, 14, 30, 90].map((n) => ({ value: String(n), label: n === 1 ? 'Changed in the last day' : `Changed in the last ${n} days` }));
const NONE: string[] = [];

function TriCheck({ state, label, onChange }: { state: 'all' | 'some' | 'none'; label: string; onChange: () => void }) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = state === 'some'; }, [state]);
  return <input ref={ref} type="checkbox" className="exp-check" aria-label={label} checked={state === 'all'} onChange={onChange} />;
}

const EntryLine = memo(function EntryLine({ e, depth, on, onToggle }: { e: Entity; depth: number; on: boolean; onToggle: (id: string) => void }) {
  const summary = usePlainText(e.summary);
  return (
    <li className={cx('exp-line', e.status === 'cut' && 'is-cut')} style={{ paddingLeft: `${2.5 + depth * 1.25}rem` }}>
      <label className="exp-line-main">
        <input type="checkbox" className="exp-check" checked={on} onChange={() => onToggle(e.id)} />
        <span className="grow">
          <span className="ent-name">{asString(e.name) || e.id}</span>
          {summary && <span className="meta clamp-1">{summary}</span>}
        </span>
      </label>
      <EntityActions id={e.id} className="exp-quiet is-over" />
      <ReviewDot id={e.id} />
      <IconButton size="sm" icon="Maximize2" label="Open full view" className="exp-quiet" onClick={() => openEntity(e.id)} />
    </li>
  );
});

export function PickTree({ state }: { state: SelectionState }) {
  const { chosen, allowed, chooseIds, index } = state;
  const [search, setSearch] = useState('');
  const [days, setDays] = useState('');
  const [savedOpen, setOpen] = usePref<string[]>('export.tree', NONE);
  const open = asStrings(savedOpen);
  const query = useDeferredValue(search);
  const picked = useMemo(() => new Set(chosen), [chosen]);
  const latest = useRef(chosen);
  latest.current = chosen;

  const groups = useMemo(() => COLLECTIONS
    .map((def) => ({ def, lines: orderLines(def.key, (index.byType[def.key] ?? []).filter(allowed), index) }))
    .filter((g) => g.lines.length > 0), [index, allowed]);

  const filtering = !!query.trim() || !!days;
  const shown = useMemo(() => {
    if (!filtering) return groups;
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const since = days ? Date.now() - Number(days) * DAY : 0;
    const fits = ({ e }: TreeLine) => {
      if (since && !(Date.parse(asString(e.updatedAt)) >= since)) return false;
      const text = `${asString(e.name)} ${e.id} ${asString(e.summary)} ${asStrings(e.tags).join(' ')}`.toLowerCase();
      return words.every((w) => text.includes(w));
    };
    // Without their neighbours, depth and group headings no longer say anything.
    return groups.map((g) => ({ def: g.def, lines: g.lines.filter(fits).map(({ e }): TreeLine => ({ e, depth: 0 })) })).filter((g) => g.lines.length > 0);
  }, [groups, filtering, query, days]);

  const toggle = useCallback((id: string) => {
    const cur = latest.current;
    chooseIds(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }, [chooseIds]);
  const setMany = (ids: string[], on: boolean) => {
    const set = new Set(ids);
    chooseIds(on ? [...new Set([...chosen, ...ids])] : chosen.filter((id) => !set.has(id)));
  };

  const shownIds = shown.flatMap((g) => g.lines.map((l) => l.e.id));
  const allShown = shownIds.length > 0 && shownIds.every((id) => picked.has(id));

  const group = (def: CollectionDef, lines: TreeLine[]) => {
    const ids = lines.map((l) => l.e.id);
    const n = ids.filter((id) => picked.has(id)).length;
    const isOpen = filtering || open.includes(def.key);
    return (
      <li key={def.key} className="exp-group">
        <div className="exp-group-head">
          <button type="button" className="exp-twist" aria-expanded={isOpen} aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${def.plural}`} disabled={filtering}
            onClick={() => setOpen(isOpen ? open.filter((k) => k !== def.key) : [...open, def.key])}><Icon name="ChevronRight" size="sm" /></button>
          <TriCheck state={n === 0 ? 'none' : n === ids.length ? 'all' : 'some'} label={`Select all ${def.plural.toLowerCase()}`} onChange={() => setMany(ids, n !== ids.length)} />
          <button type="button" className="exp-group-name" tabIndex={-1} disabled={filtering} onClick={() => setOpen(isOpen ? open.filter((k) => k !== def.key) : [...open, def.key])}>
            <IconTile size="sm" icon={def.icon} hue={def.hue} /><span className="truncate grow">{def.plural}</span>
            <span className="meta">{n ? `${n} of ${ids.length}` : ids.length}</span>
          </button>
        </div>
        {isOpen && (
          <ul>
            {lines.map(({ e, depth, head }) => [
              head && <li key={`${e.id}-head`} className="label exp-subhead">{head}</li>,
              <EntryLine key={e.id} e={e} depth={depth} on={picked.has(e.id)} onToggle={toggle} />,
            ])}
          </ul>
        )}
      </li>
    );
  };

  return (
    <div className="stack gap-2">
      <div className="row wrap gap-2">
        <SearchInput className="exp-search" value={search} onChange={setSearch} placeholder="Search entries" />
        <Select label="Last changed" value={days} placeholder="Changed any time" onChange={setDays} options={RECENT} />
      </div>
      <div className="row gap-1">
        <span className="meta grow">{chosen.length} selected</span>
        {filtering && shownIds.length > 0 && <Button size="sm" variant="ghost" onClick={() => setMany(shownIds, !allShown)}>{allShown ? 'Deselect these' : `Select these ${shownIds.length}`}</Button>}
        {chosen.length > 0 && <Button size="sm" variant="ghost" onClick={() => chooseIds([])}>Select none</Button>}
      </div>
      {shown.length ? <ul className="exp-tree">{shown.map((g) => group(g.def, g.lines))}</ul> : <p className="meta">{filtering ? 'Nothing matches' : 'No entries yet'}</p>}
    </div>
  );
}
