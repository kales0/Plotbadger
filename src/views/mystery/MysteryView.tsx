// The mystery: a board of clues and secrets, what the player knows beat by beat, and the case files.

import { useCallback, useDeferredValue, useMemo, useState } from 'react';
import { Dock } from '../../canvas/Dock.tsx';
import type { Preset } from '../../entity/index.ts';
import { NewButton, PickContext, quickCreate, useFieldOptions } from '../../entity/index.ts';
import { showEntry } from '../../lib/home.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { Button, EmptyState, IconButton, SearchInput, SegmentedControl, Select, Toggle, Toolbar, ViewHeader } from '../../ui/index.ts';
import { addTo } from './actions.ts';
import { Board } from './Board.tsx';
import { CLUE_KIND, kindLabel, SUBTLETIES } from './boardNodes.tsx';
import type { BoardApi } from './boardNodes.tsx';
import { CASE_STATUSES, CaseFiles, reviveCaseList } from './CaseFiles.tsx';
import type { CaseListState } from './CaseFiles.tsx';
import { MysteryPanel } from './Dock.tsx';
import { Ledger } from './Ledger.tsx';
import type { ActRow } from './layout.ts';
import { FilterMenu } from './linkKit.tsx';
import { applyFilters, filterCount, NO_FILTERS, readMystery, reviveFilters } from './model.ts';
import type { MysteryFilters } from './model.ts';
import './MysteryView.css';

type Tab = 'board' | 'ledger' | 'cases';

export default function MysteryView() {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const m = useMemo(() => readMystery(index, branch), [index, branch]);
  const nameOf = useCallback((id: string) => asString(index.byId.get(id)?.name) || id, [index]);

  const [savedTab, setTab] = usePref<Tab>('mystery.tab', 'board');
  const tab: Tab = savedTab === 'ledger' || savedTab === 'cases' ? savedTab : 'board';
  const [rawFilters, saveFilters] = usePref<unknown>('mystery.filters', null);
  const filters = useMemo(() => reviveFilters(rawFilters), [rawFilters]);
  const update = (patch: Partial<MysteryFilters>) => saveFilters({ ...filters, ...patch });
  const [allBeats, setAllBeats] = usePref<boolean>('mystery.allBeats', false);
  const [skipEmpty, setSkipEmpty] = usePref('mystery.skipEmpty', false);
  const [asPlayer, setAsPlayer] = usePref('mystery.asPlayer', false);
  const [savedView, setViewpoint] = usePref<string | null>('mystery.viewpoint', null);
  const [rawCaseList, saveCaseList] = usePref<unknown>('mystery.cases', null);
  const caseList = useMemo(() => reviveCaseList(rawCaseList), [rawCaseList]);
  const updateCases = (patch: Partial<CaseListState>) => saveCaseList({ ...caseList, ...patch });
  const [openCases, setOpenCases] = usePref<string[]>('mystery.openCases', []);

  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<{ id: string | null; at: number }>({ id: null, at: 0 });

  const shown = useMemo(() => applyFilters(m, filters, query), [m, filters, query]);
  const count = filterCount(filters);
  const filtering = count > 0 || !!query.trim();
  const clear = () => { setSearch(''); saveFilters(null); saveCaseList({ ...caseList, status: [], unresolved: false }); };

  const everyAct = useMemo(() => m.acts.map((g): ActRow => ({ id: g.act?.id ?? '', beats: g.beats.map((b) => b.id) })), [m]);
  const boardActs = useMemo(() => {
    const used = new Set([...shown.secrets].flatMap((id) => m.secrets.get(id)!.outs));
    for (const id of shown.clues) { const at = m.clues.get(id)!.foundIn; if (at) used.add(at); }
    const rows = everyAct.map((row): ActRow => ({ id: row.id, beats: row.beats.filter((id) => used.has(id) || (allBeats && (!filters.acts.length || filters.acts.includes(row.id)))) }));
    // An act is only named when one of its beats stands under the name.
    return rows.filter((r) => r.beats.length > 0);
  }, [m, shown, everyAct, allBeats, filters.acts]);
  const regionIds = useMemo(() => {
    const loose = [...shown.secrets].some((id) => m.secrets.get(id)!.cases.length === 0);
    const cases = m.cases.filter((c) => (filters.cases.length ? filters.cases.includes(c.id) : !filtering || [...shown.secrets].some((id) => m.secrets.get(id)!.cases.includes(c.id)))).map((c) => c.id);
    return [...cases, ...(loose ? [null] : [])];
  }, [m, shown, filters.cases, filtering]);
  const ledgerBeats = useMemo(() => {
    const used = new Set<string>();
    for (const id of shown.clues) used.add(m.clues.get(id)!.foundIn ?? '');
    for (const id of shown.secrets) for (const b of m.secrets.get(id)!.outs) used.add(b);
    return m.beats.filter((b) => (skipEmpty ? used.has(b.id) || !!asString(b.playerBelieves).trim() : true) && (!filters.acts.length || filters.acts.includes(m.actOf(b.id))));
  }, [m, shown, skipEmpty, filters.acts]);

  const viewpoint = savedView && m.rank.has(savedView) ? savedView : ledgerBeats[0]?.id ?? null;
  const step = (by: number) => {
    const at = ledgerBeats.findIndex((b) => b.id === viewpoint);
    const next = ledgerBeats[Math.min(ledgerBeats.length - 1, Math.max(0, at + by))];
    if (next) setViewpoint(next.id);
  };

  const readable = selected && (m.clues.has(selected) || m.secrets.has(selected) || m.rank.has(selected)) ? selected : null;
  const close = useCallback(() => setSelected(null), []);
  // A click on the card that is open under the board closes it again.
  const select = useCallback((id: string | null) => setSelected((now) => (now === id ? null : id)), []);
  useEscape(!!readable && tab !== 'cases', close);
  // A name clicked under the board or the table: a clue, a secret or a beat that stands there is selected, as a click on
  // its card does, and the board moves to it. `pickHere` says whether it did; anything else has its own page.
  const here = useMemo(() => new Set([...shown.clues, ...shown.secrets, ...(tab === 'ledger' ? ledgerBeats.map((b) => b.id) : boardActs.flatMap((r) => r.beats))]), [shown, tab, ledgerBeats, boardActs]);
  const pickHere = useCallback((id: string): boolean => {
    if (!here.has(id)) return false;
    setSelected(id);
    setFocus({ id, at: Date.now() });
    return true;
  }, [here]);
  const pick = useCallback((id: string) => { if (!pickHere(id)) showEntry(id); }, [pickHere]);

  const add = useCallback(async (type: 'clues' | 'secrets', preset: Preset = {}): Promise<string | null> => {
    const e = await quickCreate(type, preset);
    if (!e) return null;
    setSelected(e.id);
    setFocus({ id: e.id, at: Date.now() });
    return e.id;
  }, []);
  const api = useMemo<BoardApi>(() => ({
    addClueFor: (secret) => { void add('clues', { pointsTo: [secret] }); },
    addSecretIn: (caseId) => { void add('secrets').then((id) => { if (id && caseId) addTo(caseId, 'secrets', id); }); },
  }), [add]);
  const addInBeat = useCallback((type: 'clues' | 'secrets', beat: string | null) => { void add(type, beat ? { [type === 'clues' ? 'beat' : 'revealBeat']: beat } : {}); }, [add]);

  const nothing = m.clues.size === 0 && m.secrets.size === 0;
  const actOptions = useMemo(() => {
    const seen = new Set<string>();
    return m.acts.filter((g) => { const id = g.act?.id ?? ''; if (seen.has(id)) return false; seen.add(id); return true; }).map((g) => ({ value: g.act?.id ?? '', label: g.act ? asString(g.act.name) : 'No act' }));
  }, [m]);
  const caseOptions = useMemo(() => [...m.cases.map((c) => ({ value: c.id, label: asString(c.name) })), ...(m.cases.length ? [{ value: '', label: 'Unfiled' }] : [])], [m]);
  const clueKinds = useFieldOptions(CLUE_KIND);
  const kindOptions = useMemo(() => clueKinds.map((o) => ({ ...o, label: kindLabel(o.value) })), [clueKinds]);

  const filterBar = (
    <>
      <SearchInput value={search} onChange={setSearch} placeholder="Search clues and secrets" />
      <FilterMenu label="Case" options={caseOptions} value={filters.cases} onChange={(cases) => update({ cases })} />
      <FilterMenu label="Act" options={actOptions} value={filters.acts} onChange={(acts) => update({ acts })} />
      <FilterMenu label="Kind" options={kindOptions} value={filters.kinds} onChange={(kinds) => update({ kinds })} />
      <FilterMenu label="Subtlety" options={SUBTLETIES} value={filters.subtlety} onChange={(subtlety) => update({ subtlety })} />
      <Toggle label="Needs a look" checked={filters.attention} onChange={(attention) => update({ attention })} />
      <Toggle label="Hide red herrings" checked={filters.noHerrings} onChange={(noHerrings) => update({ noHerrings })} />
      {filtering && <Button variant="ghost" size="sm" icon="X" onClick={clear}>Clear</Button>}
    </>
  );

  return (
    <div className="view">
      <ViewHeader
        title="Mystery board" icon="Eye" hue="rose"
        actions={tab === 'cases'
          ? m.cases.length > 0 && <NewButton type="cases">New case</NewButton>
          : !(nothing && tab === 'board') && <><Button icon="Plus" onClick={() => { void add('clues'); }}>Clue</Button><Button icon="Plus" onClick={() => { void add('secrets'); }}>Secret</Button></>}
      >
        <Toolbar>
          <SegmentedControl<Tab> label="Show" value={tab} onChange={setTab} options={[
            { value: 'board', label: 'Clues and secrets', icon: 'Waypoints' }, { value: 'ledger', label: 'What the player knows', icon: 'Eye' }, { value: 'cases', label: 'Case files', icon: 'FolderSearch' },
          ]} />
          {tab === 'board' && !nothing && (
            <>
              {filterBar}
              <span className="spacer" />
              {m.beats.length > 0 && <Toggle label="All beats" checked={allBeats} onChange={setAllBeats} />}
            </>
          )}
          {tab === 'ledger' && m.beats.length > 0 && (
            <>
              {!nothing && filterBar}
              <Toggle label="Hide empty beats" checked={skipEmpty} onChange={setSkipEmpty} />
              <span className="spacer" />
              {asPlayer && ledgerBeats.length > 0 && (
                <span className="row gap-1">
                  <IconButton icon="ChevronLeft" size="sm" label="Previous beat" disabled={viewpoint === ledgerBeats[0]?.id} onClick={() => step(-1)} />
                  <Select size="sm" label="As of beat" value={viewpoint ?? ''} onChange={setViewpoint} options={ledgerBeats.map((b) => ({ value: b.id, label: asString(b.name) || b.id }))} />
                  <IconButton icon="ChevronRight" size="sm" label="Next beat" disabled={viewpoint === ledgerBeats[ledgerBeats.length - 1]?.id} onClick={() => step(1)} />
                </span>
              )}
              <SegmentedControl<'truth' | 'player'> label="Point of view" value={asPlayer ? 'player' : 'truth'} onChange={(v) => setAsPlayer(v === 'player')}
                options={[{ value: 'truth', label: 'Truth' }, { value: 'player', label: "Player's view" }]} />
            </>
          )}
          {tab === 'cases' && m.cases.length > 0 && (
            <>
              <SearchInput value={search} onChange={setSearch} placeholder="Search case files" />
              <FilterMenu label="Status" options={CASE_STATUSES} value={caseList.status} onChange={(status) => updateCases({ status })} />
              <Toggle label="Not resolved in any beat" checked={caseList.unresolved} onChange={(unresolved) => updateCases({ unresolved })} />
              <span className="spacer" />
              <Button variant="ghost" size="sm" onClick={() => setOpenCases(openCases.length ? [] : m.cases.map((c) => c.id))}>{openCases.length ? 'Collapse all' : 'Expand all'}</Button>
              <Select size="sm" label="Sort by" value={caseList.sort} onChange={(sort) => updateCases({ sort: sort as CaseListState['sort'] })}
                options={[{ value: 'story', label: 'Story order' }, { value: 'name', label: 'Name' }, { value: 'changed', label: 'Last changed' }]} />
            </>
          )}
        </Toolbar>
      </ViewHeader>

      {tab === 'cases' ? (
        <CaseFiles m={m} state={caseList} search={query} open={openCases} setOpen={setOpenCases} nameOf={nameOf} onClear={clear} />
      ) : tab === 'board' && nothing ? (
        <div className="view-body mys-start">
          <Button size="md" icon="KeyRound" hue="rose" onClick={() => { void add('secrets'); }}>Add a secret</Button>
          <Button size="md" icon="Search" hue="coral" onClick={() => { void add('clues'); }}>Add a clue</Button>
        </div>
      ) : tab === 'ledger' && m.beats.length === 0 ? (
        <div className="view-body"><EmptyState icon="Workflow" hue="lavender" title="No beats yet" actions={<NewButton type="beats">Add a beat</NewButton>} /></div>
      ) : (
        <PickContext.Provider value={pick}>
        <div className="cv-stage">
          <div className="cv-stage-main">
            {tab === 'board' ? (
              filtering && shown.clues.size + shown.secrets.size === 0
                ? <EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} />
                : <Board m={m} shown={shown} acts={boardActs} everyAct={everyAct} regionIds={regionIds} nameOf={nameOf} selected={readable} onSelect={select}
                    fitKey={`${JSON.stringify(filters)}|${query}|${allBeats}|${branch ?? ''}`} focus={focus} api={api} />
            ) : (
              <Ledger m={m} shown={shown} beats={ledgerBeats} nameOf={nameOf} asPlayer={asPlayer} viewpoint={viewpoint} onViewpoint={setViewpoint}
                selected={readable} onSelect={select} onAdd={addInBeat} />
            )}
          </div>
          <Dock open={!!readable} label="Selected entry">
            {readable && <MysteryPanel id={readable} m={m} nameOf={nameOf} onClose={close} onAddClue={api.addClueFor} onPick={pickHere} />}
          </Dock>
        </div>
        </PickContext.Provider>
      )}
    </div>
  );
}
