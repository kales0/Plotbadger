// Two orders of the same events: when they happened, and when the player finds out.

import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { orderedBeats } from '../../../shared/access.ts';
import type { Beat } from '../../../shared/types.ts';
import { NewButton, PickContext } from '../../entity/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { useScale } from '../../lib/scale.ts';
import { useCollection, useIndex, useBadger } from '../../lib/store.ts';
import { plural } from '../../lib/util.ts';
import { Button, Chip, EmptyState, SegmentedControl, Toggle, Toolbar, ViewHeader } from '../../ui/index.ts';
import type { Choice } from '../../ui/index.ts';
import { Dock } from './Dock.tsx';
import { TimelineFilters } from './filters.tsx';
import { HappenedMode } from './HappenedMode.tsx';
import { useSize } from './hooks.ts';
import type { Density } from './layout.ts';
import { LearnedMode } from './LearnedMode.tsx';
import { beatsByAct, byTime, chainOf, filterEvents, linesOf, NO_FILTERS, NO_TRACK, readEvent, reviveFilters, TRACKS } from './model.ts';
import type { Filters } from './model.ts';
import './TimelineView.css';

type Mode = 'happened' | 'learned';
const MODES: Choice<Mode>[] = [
  { value: 'happened', label: 'As it happened', icon: 'CalendarClock' },
  { value: 'learned', label: 'As the player learns it', icon: 'Eye' },
];

export default function TimelineView() {
  const entities = useCollection('events');
  const actEntities = useCollection('acts');
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  useScale(); // sizes below are measured in px and turned into rem
  const [mode, setMode] = usePref<Mode>('timeline.mode', 'happened');
  const [density, setDensity] = usePref<Density>('timeline.density', 'comfortable');
  const [saved, setSaved] = usePref<Partial<Filters> | null>('timeline.filters', null);
  const filters = useMemo(() => reviveFilters(saved), [saved]);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search);
  const focus = useViewFocus();
  const [selected, setSelected] = useState<string | null>(null);
  const [reveal, setReveal] = useState<string | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const stage = useSize(stageRef);

  const all = useMemo(() => entities.map(readEvent), [entities]);
  const events = useMemo(() => filterEvents(all, filters, query, index).sort(byTime), [all, filters, query, index]);
  const known = useMemo(() => (all.some((e) => !e.track) ? [...TRACKS, NO_TRACK] : TRACKS), [all]);
  // With nothing on the timeline there are no filter controls either, so every lane is shown.
  const tracks = useMemo(() => (all.length ? known.filter((t) => !filters.hidden.includes(t.key)) : known), [all, known, filters.hidden]);

  const beats = useMemo(() => orderedBeats(index, activeBranch), [index, activeBranch]);
  const acts = useMemo(() => beatsByAct(beats, actEntities, index), [beats, actEntities, index]);
  const effectBeats = useMemo<Beat[]>(() => {
    const hit = new Set(events.flatMap((e) => e.causes));
    return beats.filter((b) => hit.has(b.id));
  }, [events, beats]);
  const lines = useMemo(() => linesOf(events, new Set(effectBeats.map((b) => b.id))), [events, effectBeats]);
  const backwards = lines.filter((l) => l.backwards);

  const alive = selected && index.byId.has(selected) ? selected : null;
  const related = useMemo(() => {
    if (!alive) return null;
    const set = chainOf(alive, lines);
    if (mode === 'learned') {
      for (const e of events) if (e.learnedIn === alive || set.has(e.id)) { set.add(e.id); if (e.learnedIn) set.add(e.learnedIn); }
    }
    return set.size > 1 ? set : null; // nothing connected: dimming everything else would say nothing
  }, [alive, lines, mode, events]);

  const release = useCallback(() => setSelected(null), []);
  const select = useCallback((id: string | null) => { setSelected(id); setReveal(id); }, []);
  useEscape(!!alive, release);
  // The name of an event or a beat anywhere on this page: it is read in the panel under the timeline. Anything else has its own page.
  const pick = useCallback((id: string) => {
    const type = useBadger.getState().entities[id]?.type;
    if (type === 'events' || type === 'beats') select(id); else showEntry(id);
  }, [select]);

  // Bring what was just selected or created into view once the panel below has opened.
  const here = !!reveal && (events.some((e) => e.id === reveal) || beats.some((b) => b.id === reveal));
  useEffect(() => {
    if (!reveal || !here) return;
    const t = setTimeout(() => {
      stageRef.current?.querySelector(`[data-tl="${CSS.escape(reveal)}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      setReveal(null);
    }, 260);
    return () => clearTimeout(t);
  }, [reveal, here]);

  const clear = () => { setSearch(''); setSaved({ ...NO_FILTERS, cut: filters.cut }); };
  const nothing = all.length > 0 && events.length === 0;
  const order = <SegmentedControl label="Show" options={MODES} value={mode === 'learned' ? 'learned' : 'happened'} onChange={setMode} />;
  return (
    <div className="view">
      <ViewHeader title="World timeline" icon="CalendarClock" hue="teal" actions={<NewButton type="events" />}>
        {all.length === 0 ? <Toolbar>{order}</Toolbar> : (
          <TimelineFilters lead={order} filters={filters} onChange={setSaved} search={search} onSearch={setSearch} tracks={known} hasCut={all.some((e) => e.cut)}
            count={`${events.length === all.length ? plural(all.length, 'event') : `${events.length} of ${all.length}`}${focus.active ? ` · ${focus.tell(events.filter((e) => focus.level(e.id) === 'in').length)}` : ''}`}>
            {backwards.length > 0 && mode !== 'learned' && (
              <Chip hue="coral" icon="TriangleAlert" onClick={() => {
                const at = backwards.findIndex((l) => l.from === alive);
                select(backwards[(at + 1) % backwards.length].from);
              }}>{plural(backwards.length, 'cause')} dated after {backwards.length === 1 ? 'its effect' : 'their effects'}</Chip>
            )}
            {mode !== 'learned' && <Toggle label="Compact cards" checked={density === 'compact'} onChange={(on) => setDensity(on ? 'compact' : 'comfortable')} />}
          </TimelineFilters>
        )}
      </ViewHeader>
      <PickContext.Provider value={pick}>
      <div className="tl-stage" ref={stageRef}>
        {nothing ? (
          <div className="tl-nothing"><EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={clear}>Clear search and filters</Button>} /></div>
        ) : mode === 'learned' ? (
          <LearnedMode events={events} acts={acts} selected={alive} related={related} onSelect={select} />
        ) : (
          <HappenedMode events={events} beats={effectBeats} tracks={tracks} lines={lines} density={density === 'compact' ? 'compact' : 'comfortable'} stage={stage}
            selected={alive} related={related} onSelect={select} onCreated={setReveal} />
        )}
        <Dock id={alive} onClose={release} />
      </div>
      </PickContext.Provider>
    </div>
  );
}
