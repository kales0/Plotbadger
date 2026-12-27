// The world read from top to bottom: facts in sections, each expanding in place.

import { Fragment, useCallback, useDeferredValue, useMemo, useState } from 'react';
import type { DragEvent } from 'react';
import { createPortal } from 'react-dom';
import type { CollectionKey, Hue } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import type { FieldOption } from '../../../shared/schema.ts';
import { Slide, useFieldOptions } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { byName } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { focusRows, FocusSplit } from '../../shell/FocusControl.tsx';
import { Badge, Button, EmptyState, Icon, IconButton, IconTile, SearchInput, Select } from '../../ui/index.ts';
import { FACT_DRAG, FactRow } from './FactRow.tsx';
import { FilterMenu, MoreFilters } from './FilterMenu.tsx';
import { CATEGORY, categoryIcon, CERTAINTIES, matchesFact, setField, VISIBILITY } from './loreModel.ts';
import type { Fact, Lore } from './loreModel.ts';

type GroupKey = 'category' | 'certainty' | 'visibility';
type SortKey = 'name' | 'relied' | 'certainty' | 'status' | 'updated' | 'created';

interface ListState { group: GroupKey; sort: SortKey; desc: boolean; category: string[]; certainty: string[]; visibility: string[]; reasoning: string[]; status: string[]; tags: string[] }
const START: ListState = { group: 'category', sort: 'name', desc: false, category: [], certainty: [], visibility: [], reasoning: [], status: [], tags: [] };

/** `by` is the choice as it reads in the "Group by" box, which stands beside filters with the same names. */
const GROUPS: Record<GroupKey, { by: string; none: string }> = {
  category: { by: 'By category', none: 'No category' },
  certainty: { by: 'By certainty', none: 'No certainty set' },
  visibility: { by: 'By who knows it', none: 'Visibility not set' },
};
const GROUP_ICON: Record<string, string> = { established: 'CircleCheck', proposed: 'CircleDot', open: 'CircleHelp', common: 'Globe', specialist: 'BookOpen', hidden: 'EyeOff' };
const groupIcon = (group: GroupKey, value: string): string => (group === 'category' ? categoryIcon(value) : Object.hasOwn(GROUP_ICON, value) ? GROUP_ICON[value] : 'Circle');
const SORTS: { value: SortKey; label: string }[] = [
  { value: 'name', label: 'Name' }, { value: 'relied', label: 'Most rests on it' }, { value: 'certainty', label: 'Certainty' },
  { value: 'status', label: 'Status' }, { value: 'updated', label: 'Last changed' }, { value: 'created', label: 'Newest' },
];
const REASONING: FieldOption[] = [{ value: 'yes', label: 'Has reasoning', hue: 'mint' }, { value: 'no', label: 'No reasoning', hue: 'butter' }];

function revive(saved: Partial<ListState> | null): ListState {
  const s = saved && typeof saved === 'object' ? saved : {};
  return {
    group: s.group && Object.hasOwn(GROUPS, s.group) ? s.group : 'category',
    sort: SORTS.some((x) => x.value === s.sort) ? s.sort as SortKey : 'name',
    desc: s.desc === true,
    category: asStrings(s.category), certainty: asStrings(s.certainty), visibility: asStrings(s.visibility),
    reasoning: asStrings(s.reasoning), status: asStrings(s.status), tags: asStrings(s.tags),
  };
}

const rankIn = (options: { value: string }[], v: string): number => { const i = options.findIndex((o) => o.value === v); return i < 0 ? options.length : i; };
const statusOf = (f: Fact): string => (MATURITY.some((m) => m.value === f.e.status) ? asString(f.e.status) : 'seed');

const COMPARE: Record<SortKey, (a: Fact, b: Fact) => number> = {
  name: () => 0,
  relied: (a, b) => b.supports.length - a.supports.length,
  certainty: (a, b) => rankIn(CERTAINTIES, a.certainty) - rankIn(CERTAINTIES, b.certainty),
  status: (a, b) => rankIn(MATURITY, statusOf(a)) - rankIn(MATURITY, statusOf(b)),
  updated: (a, b) => asString(b.e.updatedAt).localeCompare(asString(a.e.updatedAt)),
  created: (a, b) => asString(b.e.createdAt).localeCompare(asString(a.e.createdAt)),
};

const none: string[] = [];
const TYPES: CollectionKey[] = ['lore'];

export function LoreList({ lore, onAdd, bar }: { lore: Lore; onAdd: (preset: Preset) => void; /** The place in the page's toolbar where the search and filters go. */ bar: HTMLElement | null }) {
  const [saved, setSaved] = usePref<Partial<ListState> | null>('lore.list', null);
  const state = useMemo(() => revive(saved), [saved]);
  const update = (patch: Partial<ListState>) => setSaved({ ...state, ...patch });
  const [closed, setClosed] = usePref<string[]>('lore.list.closed', none);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set());
  const [over, setOver] = useState<string | null>(null);

  const categories = useFieldOptions(CATEGORY);
  const visibilities = useFieldOptions(VISIBILITY);
  const focus = useViewFocus();
  const shown = useMemo(() => focus.sort(lore.facts.filter((f) => (
    (!state.category.length || state.category.includes(f.category))
    && (!state.certainty.length || state.certainty.includes(f.certainty))
    && (!state.visibility.length || state.visibility.includes(f.visibility))
    && (!state.reasoning.length || state.reasoning.includes(f.reasoned ? 'yes' : 'no'))
    && (!state.status.length || state.status.includes(statusOf(f)))
    && (!state.tags.length || asStrings(f.e.tags).some((t) => state.tags.includes(t)))
    && matchesFact(f, query)
  )).sort((a, b) => (COMPARE[state.sort](a, b) || byName(a.e, b.e)) * (state.desc ? -1 : 1))), [lore, state, query, focus]);
  const inFocus = focus.active ? shown.filter((f) => focus.level(f.id) === 'in').length : 0;

  const { none: unset } = GROUPS[state.group];
  const options = state.group === 'category' ? categories : state.group === 'visibility' ? visibilities : CERTAINTIES;
  const sections = useMemo(() => {
    const map = new Map<string, Fact[]>();
    for (const f of shown) { const l = map.get(f[state.group]); if (l) l.push(f); else map.set(f[state.group], [f]); }
    // Facts are in focus order already, so the first of a section says how close the section is.
    const close = (facts: Fact[]) => focus.rank(facts[0].id);
    return [...map].sort(([a, x], [b, y]) => close(x) - close(y) || rankIn(options, a) - rankIn(options, b) || (a ? 0 : 1) - (b ? 0 : 1))
      .map(([value, facts]) => { const o = options.find((x) => x.value === value); return { value, facts, label: o?.label ?? (value || unset), hue: (o?.hue ?? 'slate') as Hue }; });
  }, [shown, state.group, options, unset, focus]);
  const cutSection = focus.active ? sections.findIndex((s) => focus.level(s.facts[0].id) === 'out') : -1;
  const tags = useMemo(() => [...new Set(lore.facts.flatMap((f) => asStrings(f.e.tags)))].sort().map((t) => ({ value: t, label: t })), [lore]);

  const toggle = useCallback((id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; }), []);
  /** `missing`: what to do with a fact that is not on the page, because a filter or a folded section hides it. */
  const reveal = useCallback((id: string, missing: (id: string) => void = showEntry) => {
    const el = document.querySelector(`.lore-list [data-fact="${CSS.escape(id)}"]`);
    if (!el) { missing(id); return; }
    setOpen((s) => new Set(s).add(id));
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, []);
  const created = useCallback((id: string) => {
    setOpen((s) => new Set(s).add(id));
    window.setTimeout(() => reveal(id, openEntity), 80);
  }, [reveal]);

  const filters = state.category.length + state.certainty.length + state.visibility.length + state.reasoning.length + state.status.length + state.tags.length;
  const clear = () => { setSearch(''); update({ category: [], certainty: [], visibility: [], reasoning: [], status: [], tags: [] }); };
  const keyOf = (value: string) => `${state.group}:${value}`;
  const allOpen = shown.length > 0 && shown.every((f) => open.has(f.id));
  const drop = (ev: DragEvent, value: string) => {
    const id = ev.dataTransfer.getData(FACT_DRAG);
    setOver(null);
    const fact = lore.byId.get(id);
    if (!fact) return;
    ev.preventDefault();
    if (fact[state.group] !== value) setField(id, state.group, value || null);
  };

  return (
    <div className="lore-tab">
      {bar && createPortal(<>
        <SearchInput value={search} onChange={setSearch} placeholder="Search lore" />
        <FilterMenu label="Category" options={categories} value={state.category} onChange={(category) => update({ category })} />
        <FilterMenu label="Certainty" options={CERTAINTIES} value={state.certainty} onChange={(certainty) => update({ certainty })} />
        <MoreFilters onClear={() => update({ visibility: [], reasoning: [], status: [], tags: [] })} groups={[
          { label: 'Who knows it', options: visibilities, value: state.visibility, onChange: (visibility) => update({ visibility }) },
          { label: 'Reasoning', options: REASONING, value: state.reasoning, onChange: (reasoning) => update({ reasoning }) },
          { label: 'Status', options: MATURITY, value: state.status, onChange: (status) => update({ status }) },
          { label: 'Tags', options: tags, value: state.tags, onChange: (v) => update({ tags: v }) },
        ]} />
        {(filters > 0 || search) && <Button size="sm" variant="ghost" icon="X" onClick={clear}>Clear</Button>}
        {/* One group that keeps to the right end, also when the row is too narrow and it goes to a second line. */}
        <span className="row wrap gap-2 lore-bar-end">
          <span className="meta">{shown.length === lore.facts.length ? `${shown.length} facts` : `${shown.length} of ${lore.facts.length}`}{focus.active && ` · ${focus.tell(inFocus)}`}</span>
          <span className="row gap-1">
            <Select size="sm" label="Sort by" value={state.sort} options={SORTS} onChange={(v) => update({ sort: v as SortKey })} />
            <IconButton size="sm" icon={state.desc ? 'ArrowUp' : 'ArrowDown'} label={state.desc ? 'Reversed order' : 'Normal order'} onClick={() => update({ desc: !state.desc })} />
          </span>
          <Select size="sm" label="Group by" value={state.group} onChange={(v) => update({ group: v as GroupKey })} options={(Object.keys(GROUPS) as GroupKey[]).map((k) => ({ value: k, label: GROUPS[k].by }))} />
          <Button size="sm" variant="ghost" icon={allOpen ? 'Minimize2' : 'Maximize2'} disabled={!shown.length}
            onClick={() => { if (allOpen) setOpen(new Set()); else { setOpen(new Set(shown.map((f) => f.id))); setClosed(none); } }}>{allOpen ? 'Collapse all' : 'Expand all'}</Button>
        </span>
      </>, bar)}
      <div className="lore-scroll">
        {sections.length === 0 ? <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} /> : (
          <div className="lore-book">
            {sections.length > 2 && (
              <nav className="lore-toc" aria-label="Sections">
                {sections.map((s) => (
                  <button key={s.value} type="button" data-hue={s.hue}
                    onClick={() => document.getElementById(`lore-${keyOf(s.value)}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>
                    <span className="hue-ink"><Icon name={groupIcon(state.group, s.value)} size="sm" /></span>
                    <span className="truncate grow">{s.label}</span><span className="meta">{s.facts.length}</span>
                  </button>
                ))}
              </nav>
            )}
            <div className="lore-list">
              {sections.map((s, n) => {
                const key = keyOf(s.value);
                const isOpen = !closed.includes(key) || !!query;
                return (
                  <Fragment key={key}>
                  {n > 0 && n === cutSection && <FocusSplit text={focus.rest} />}
                  <section id={`lore-${key}`} className={cx('lore-section', over === s.value && 'is-over')} data-hue={s.hue}
                    onDragOver={(ev) => { if (ev.dataTransfer.types.includes(FACT_DRAG)) { ev.preventDefault(); if (over !== s.value) setOver(s.value); } }}
                    onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as globalThis.Node | null)) setOver(null); }}
                    onDrop={(ev) => drop(ev, s.value)}>
                    <button type="button" className="lore-section-head" aria-expanded={isOpen} onClick={() => setClosed(closed.includes(key) ? closed.filter((x) => x !== key) : [...closed, key])}>
                      <IconTile icon={groupIcon(state.group, s.value)} hue={s.hue} />
                      <span className="title">{s.label}</span><Badge hue={s.hue}>{s.facts.length}</Badge>
                      <Icon name={isOpen ? 'ChevronDown' : 'ChevronRight'} size="sm" className="faint" />
                    </button>
                    <Slide open={isOpen}>
                      <div className="lore-rows">
                        {focusRows(s.facts, focus, (f) => <FactRow key={f.id} fact={f} open={open.has(f.id)} onToggle={toggle} onPick={reveal} onCreated={created} draggable showCategory={state.group !== 'category'} />)}
                        <button type="button" className="lore-new" onClick={() => onAdd(s.value ? { [state.group]: s.value } : {})}><Icon name="Plus" size="sm" />Fact</button>
                      </div>
                    </Slide>
                  </section>
                  </Fragment>
                );
              })}
              <DeletedLine types={TYPES} />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
