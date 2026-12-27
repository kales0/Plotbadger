// Puzzles: what each one needs and opens up as a chart, and the same puzzles by where they happen.

import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Dock, DockEntryHead, IN_DOCK_HEAD } from '../../canvas/Dock.tsx';
import type { Preset } from '../../entity/index.ts';
import { EntityChip, EntityPicker, EntitySheet, PickContext, quickCreate } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asString, plural } from '../../lib/util.ts';
import { Button, EmptyState, SearchInput, SegmentedControl, Select, Toggle, Toolbar, ViewHeader } from '../../ui/index.ts';
import { FilterMenu } from '../mystery/linkKit.tsx';
import { ByLocation } from './ByLocation.tsx';
import type { PuzzleSort } from './ByLocation.tsx';
import { Chart } from './Chart.tsx';
import { chartIds, DIFFICULTIES, filterPuzzles, isFiltering, readPuzzles, revivePuzzleFilters, UNLOCKABLE } from './model.ts';
import type { PuzzleFilters } from './model.ts';
import { PuzzleSheet } from './PuzzleSheet.tsx';
import './PuzzlesView.css';

type Tab = 'chart' | 'places';
const NOTHING: string[] = [];

export default function PuzzlesView() {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const m = useMemo(() => readPuzzles(index, branch), [index, branch]);
  const nameOf = useCallback((id: string) => asString(index.byId.get(id)?.name) || id, [index]);

  const [savedTab, setTab] = usePref<Tab>('puzzles.tab', 'chart');
  const tab: Tab = savedTab === 'places' ? 'places' : 'chart';
  const [raw, saveFilters] = usePref<unknown>('puzzles.filters', null);
  const filters = useMemo(() => revivePuzzleFilters(raw), [raw]);
  const update = (patch: Partial<PuzzleFilters>) => saveFilters({ ...filters, ...patch });
  const [sort, setSort] = usePref<PuzzleSort>('puzzles.sort', 'story');
  const [everyPlace, setEveryPlace] = usePref('puzzles.everyPlace', false);
  const [open, setOpen] = usePref<string[]>('puzzles.open', NOTHING);
  const [shut, setShut] = usePref<string[]>('puzzles.shut', NOTHING);

  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string | null; at: number }>({ id: null, at: 0 });

  const shown = useMemo(() => filterPuzzles(m, filters, query, index), [m, filters, query, index]);
  const ids = useMemo(() => chartIds(m, shown, filters), [m, shown, filters]);
  const story = useViewFocus();
  const filtering = isFiltering(filters) || !!query.trim();
  const clear = () => { setSearch(''); saveFilters(null); };

  const current = selected && (m.puzzles.has(selected) || m.things.has(selected)) ? selected : null;
  const close = useCallback(() => setSelected(null), []);
  // A click on the card that is open under the chart closes it again.
  const select = useCallback((id: string | null) => setSelected((now) => (now === id ? null : id)), []);
  useEscape(!!current && tab === 'chart', close);
  // A name in the dock under the chart: a puzzle or a thing that is on the chart is read in that dock. Anything else has its own page.
  const pick = useCallback((id: string) => {
    if (m.puzzles.has(id) || m.things.has(id)) { setSelected(id); setFocus({ id, at: Date.now() }); } else showEntry(id);
  }, [m]);

  const add = useCallback(async () => {
    const preset: Preset = {};
    if (filters.locations.length === 1 && filters.locations[0]) preset.location = filters.locations[0];
    if (filters.beats.length === 1 && filters.beats[0]) preset.beat = filters.beats[0];
    const e = await quickCreate('puzzles', preset);
    if (!e) return;
    setSelected(e.id);
    setFocus({ id: e.id, at: Date.now() });
    if (tab === 'places') setOpen([...open, e.id]);
  }, [filters, tab, open, setOpen]);

  const options = useMemo(() => {
    const places = new Set<string>();
    const beats = new Set<string>();
    const acts = new Map<string, string>();
    for (const p of m.puzzles.values()) {
      // Offer the places around it too: filtering by a building finds the puzzles in its rooms.
      let at = p.location;
      while (at && index.byId.has(at) && !places.has(at)) { places.add(at); at = asString(index.byId.get(at)?.parent); }
      if (p.beat && m.rank.has(p.beat)) { beats.add(p.beat); const act = m.actOf(p.beat); if (act) acts.set(act, nameOf(act)); }
    }
    const named = (id: string) => ({ value: id, label: nameOf(id) });
    return {
      locations: [...places].map(named).sort((a, b) => a.label.localeCompare(b.label)),
      beats: m.beats.filter((b) => beats.has(b.id)).map((b) => named(b.id)),
      acts: m.acts.filter((g) => g.act && acts.has(g.act.id)).map((g) => named(g.act!.id)).filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i),
    };
  }, [m, index, nameOf]);
  // "Leads to" only makes sense for things that are on the chart.
  const offChart = useMemo(() => UNLOCKABLE.flatMap((k) => index.byType[k] ?? []).map((e) => e.id).filter((id) => !m.puzzles.has(id) && !m.things.has(id)), [index, m]);

  if (m.puzzles.size === 0) {
    return (
      <div className="view">
        <ViewHeader title="Puzzles" icon="Puzzle" hue="sky" />
        <div className="view-body puz-start"><Button variant="primary" icon="Plus" onClick={() => { void add(); }}>Add the first puzzle</Button></div>
      </div>
    );
  }

  const puzzle = current ? m.puzzles.get(current) : undefined;
  const dock = current && (
    <PickContext.Provider value={pick}>
      <DockEntryHead id={current} onClose={close} />
      {/* A new element for each entry, so the text of the next one starts at its top. */}
      <div className="cv-dock-body" key={current}>
        {puzzle ? <PuzzleSheet p={puzzle} all={m.puzzles} inDock /> : <EntitySheet id={current} omit={IN_DOCK_HEAD} />}
      </div>
    </PickContext.Provider>
  );
  const shownOpen = shown.some((p) => open.includes(p.id));

  return (
    <div className="view">
      <ViewHeader title="Puzzles" icon="Puzzle" hue="sky" actions={<Button variant="primary" icon="Plus" onClick={() => { void add(); }}>Puzzle</Button>}>
        <Toolbar>
          <SegmentedControl<Tab> label="Show" value={tab} onChange={setTab} options={[{ value: 'chart', label: 'Chart', icon: 'Workflow' }, { value: 'places', label: 'By location', icon: 'MapPin' }]} />
          <SearchInput value={search} onChange={setSearch} placeholder="Search puzzles" />
          <FilterMenu label="Location" options={options.locations} value={filters.locations} onChange={(locations) => update({ locations })} />
          <FilterMenu label="Act" options={options.acts} value={filters.acts} onChange={(acts) => update({ acts })} />
          <FilterMenu label="Beat" options={options.beats} value={filters.beats} onChange={(beats) => update({ beats })} />
          <FilterMenu label="Difficulty" options={DIFFICULTIES} value={filters.difficulty} onChange={(difficulty) => update({ difficulty })} />
          {filters.leadsTo
            ? <span className="row gap-1"><span className="meta">Leads to</span><EntityChip id={filters.leadsTo} onRemove={() => update({ leadsTo: '' })} /></span>
            : <EntityPicker to={UNLOCKABLE} value={NOTHING} exclude={offChart} allowCreate={false} placeholder="Show only what leads to…" onChange={([id]) => update({ leadsTo: id ?? '' })}
                trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>Leads to…</Button>} />}
          <Toggle label="Needs a look" checked={filters.attention} onChange={(attention) => update({ attention })} />
          {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
          <span className="spacer" />
          <span className="meta">{filtering ? `${shown.length} of ${m.puzzles.size}` : plural(m.puzzles.size, 'puzzle')}{story.active && ` · ${story.tell(shown.filter((p) => story.level(p.id) === 'in').length)}`}</span>
          {tab === 'places' && (
            <>
              <Toggle label="Places without puzzles" checked={everyPlace} onChange={setEveryPlace} />
              <Button variant="ghost" size="sm" onClick={() => setOpen(shownOpen ? [] : shown.map((p) => p.id))}>{shownOpen ? 'Collapse all' : 'Expand all'}</Button>
              <Select size="sm" label="Sort by" value={sort} onChange={(v) => setSort(v as PuzzleSort)} options={[{ value: 'story', label: 'Story order' }, { value: 'name', label: 'Name' }, { value: 'difficulty', label: 'Difficulty' }]} />
            </>
          )}
        </Toolbar>
      </ViewHeader>
      {shown.length === 0 ? (
        <div className="view-body"><EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} /></div>
      ) : tab === 'places' ? (
        <ByLocation m={m} shown={shown} sort={sort} everyPlace={everyPlace} open={open} setOpen={setOpen} shut={shut} setShut={setShut} />
      ) : (
        <div className="cv-stage">
          <div className="cv-stage-main">
            <Chart m={m} ids={ids} nameOf={nameOf} selected={current} onSelect={select} fitKey={`${JSON.stringify(filters)}|${query}|${branch ?? ''}`} focus={focus} />
          </div>
          <Dock open={!!current} label="Selected entry">{dock}</Dock>
        </div>
      )}
    </div>
  );
}
