// The story as the player lives it, beat by beat, worked out from the data.

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { NewButton } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { setQuery, useRoute } from '../../lib/router.ts';
import { useIndex } from '../../lib/store.ts';
import { asString, asStrings, plural } from '../../lib/util.ts';
import { useFocusChange } from '../../story/focusActions.tsx';
import { Button, EmptyState, SearchInput, SegmentedControl, SplitPane, Toolbar, ViewHeader } from '../../ui/index.ts';
import { BeatPane } from './BeatPane.tsx';
import { usePlaythrough } from './data.ts';
import { FilterMenu, useOpenSet } from './Entry.tsx';
import { Rail, statusOf, Stepper } from './Stepper.tsx';
import { Unreachable } from './Unreachable.tsx';
import './WalkthroughView.css';

interface Filters { status: string[]; act: string[]; weight: string[] }
const NO_FILTERS: Filters = { status: [], act: [], weight: [] };
const STATUS = [
  { value: 'blocked', label: 'Something missing', hue: 'coral' as const },
  { value: 'fine', label: 'Nothing missing', hue: 'mint' as const },
  { value: 'empty', label: 'Nothing set yet', hue: 'slate' as const },
];
const WEIGHTS = COLLECTION_BY_KEY.beats.fields.find((f) => f.key === 'weight')?.options ?? [];
/** Places where arrow keys already mean something. */
const KEEPS_ARROWS = 'input, textarea, select, [contenteditable="true"], [role="menu"], [role="listbox"], [role="radiogroup"], [role="tablist"], [role="separator"], .drawer, .ui-popover, .ui-modal, .ui-lightbox';

export default function WalkthroughView() {
  const play = usePlaythrough();
  const index = useIndex();
  const { query } = useRoute();
  const [tab, setTab] = usePref<'steps' | 'never'>('play.tab', 'steps');
  const [remembered, remember] = usePref<string>('play.beat', '');
  const [saved, setSaved] = usePref<Partial<Filters>>('play.filters', NO_FILTERS);
  const filters = useMemo<Filters>(() => ({ status: asStrings(saved?.status), act: asStrings(saved?.act), weight: asStrings(saved?.weight) }), [saved]);
  const [search, setSearch] = useState('');
  const text = useDeferredValue(search).trim().toLowerCase();
  const open = useOpenSet('play.open');
  const [folded, setFolded] = usePref('play.listFolded', false);
  const main = useRef<HTMLDivElement>(null);

  const shown = useMemo(() => play.beats.filter((s) => (!filters.status.length || filters.status.includes(statusOf(s)))
    && (!filters.act.length || filters.act.includes(s.act ?? ''))
    && (!filters.weight.length || filters.weight.includes(asString(s.beat.weight)))
    && (!text || `${asString(s.beat.name)} ${asString(s.beat.summary)}`.toLowerCase().includes(text))), [play, filters, text]);
  const acts = useMemo(() => {
    const ids = [...new Set(play.beats.map((s) => s.act ?? ''))];
    return ids.length < 2 ? [] : ids.map((id) => ({ value: id, label: id ? asString(index.byId.get(id)?.name) || id : 'No act' }));
  }, [play, index]);

  const find = (id: string | undefined) => (id ? play.beats.find((s) => s.beat.id === id) : undefined);
  const step = find(query.beat) ?? find(asString(remembered)) ?? play.beats[0];
  const go = useCallback((id: string) => {
    remember(id);
    setQuery({ beat: id });
    main.current?.closest('.ui-split-main')?.scrollTo({ top: 0 });
  }, [remember]);

  // A new focus: its beats come into view, and one of them is the beat she reads.
  const [bring, setBring] = useState(0);
  useFocusChange('play', (focus, _kind, arrived) => {
    // Sent here to look at one beat: that comes first.
    if (!step || (arrived && find(query.beat))) return false;
    if (!focus.beats.has(step.beat.id)) {
      const first = [...shown, ...play.beats].find((s) => focus.beats.has(s.beat.id));
      if (!first) return false;
      go(first.beat.id);
    }
    setBring((n) => n + 1);
    return true;
  });

  const at = step?.index ?? 0;
  const steps = tab !== 'never';
  useEffect(() => {
    if (!steps) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (!by || (e.target instanceof Element && e.target.closest(KEEPS_ARROWS))) return;
      const next = play.beats[at + by];
      if (next) { e.preventDefault(); go(next.beat.id); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [steps, play, at, go]);

  const blocked = play.beats.filter((s) => s.blockers.length);
  const filtering = !!text || filters.status.length + filters.act.length + filters.weight.length > 0;
  const update = (patch: Partial<Filters>) => setSaved({ ...filters, ...patch });
  const clear = () => { setSearch(''); setSaved(NO_FILTERS); };

  return (
    <div className="view">
      <ViewHeader title="Beats" icon="Footprints" hue="mint"
        actions={blocked.length ? (
          <Button hue="coral" icon="TriangleAlert" onClick={() => { setTab('steps'); go(blocked[0].beat.id); }}>
            {plural(play.blockerCount, 'thing')} {play.blockerCount === 1 ? 'stops' : 'stop'} the story at {plural(blocked.length, 'beat')}
          </Button>
        ) : undefined}>
        {play.beats.length > 0 && (
          <Toolbar>
            <SegmentedControl label="Show" value={steps ? 'steps' : 'never'} onChange={setTab}
              options={[{ value: 'steps', label: 'Beat by beat', icon: 'Footprints' }, { value: 'never', label: `Unreachable${play.never.length ? ` (${play.never.length})` : ''}`, icon: 'Unplug' }]} />
            {steps && (
              <>
                <SearchInput value={search} onChange={setSearch} placeholder="Search beats" />
                <FilterMenu label="Progress" options={STATUS} value={filters.status} onChange={(status) => update({ status })} />
                <FilterMenu label="Act" options={acts} value={filters.act} onChange={(act) => update({ act })} />
                <FilterMenu label="Weight" options={WEIGHTS} value={filters.weight} onChange={(weight) => update({ weight })} />
                {filtering && <><Button size="sm" variant="ghost" icon="X" onClick={clear}>Clear</Button><span className="meta">{shown.length} of {play.beats.length}</span></>}
              </>
            )}
          </Toolbar>
        )}
      </ViewHeader>
      {!step ? <EmptyState icon="Footprints" hue="mint" title="No beats yet" actions={<NewButton type="beats">Add the first beat</NewButton>} />
        : !steps ? <Unreachable play={play} />
          : folded ? (
            <div className="play-folded">
              <Rail steps={shown.length ? shown : play.beats} selected={step.beat.id} onSelect={go} onShow={() => setFolded(false)} />
              <div className="ui-split-main"><div ref={main}><BeatPane key={step.beat.id} play={play} step={step} open={open} onGo={go} /></div></div>
            </div>
          ) : (
            <SplitPane side="left" prefKey="playthrough" defaultWidth={21} min={15} max={36}
              panel={shown.length ? <Stepper steps={shown} selected={step.beat.id} onSelect={go} bring={bring} /> : <EmptyState compact icon="Search" title="Nothing matches" actions={<Button size="sm" onClick={clear}>Clear</Button>} />}>
              <div ref={main}><BeatPane key={step.beat.id} play={play} step={step} open={open} onGo={go} onHideList={() => setFolded(true)} /></div>
            </SplitPane>
          )}
    </div>
  );
}
