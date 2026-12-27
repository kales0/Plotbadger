// Everything about one place: its text, the beats it is part of, and what is there.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Hue, ImageRef } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { Playthrough } from '../../../shared/playthrough.ts';
import { ConnectionList, connectionGroups, EntityActions, EntityArt, EntityChip, EntityPicker, EntitySheet, FieldEditor, LinksEditor, MarkdownEditor, omitAllBut, PickContext, quickCreate, ReviewDot, Slide, StatusSelect, usePickListed } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { showEntry } from '../../lib/home.ts';
import { patchEntity, useBadger, useEntity, useIndex } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx, isEmpty } from '../../lib/util.ts';
import { CinematicNote } from '../../story/CinematicNote.tsx';
import { CINEMATIC, cinematicPreset } from '../../story/cinematics.ts';
import { Button, Icon, IconButton, OptionSelect, tipProps } from '../../ui/index.ts';
import { AgentFlag } from '../review/AskAgent.tsx';
import { patch, setList } from '../walkthrough/data.ts';
import { EntryRow, useOpenSet } from '../walkthrough/Entry.tsx';
import type { OpenSet } from '../walkthrough/Entry.tsx';
import { NOTHING, placeState, reachText } from './places.ts';
import type { Contents, PlaceState, WayPair } from './places.ts';
import { AddWay, WayRows } from './Ways.tsx';

const LOC = COLLECTION_BY_KEY.locations;
export const KIND = LOC.fields.find((f) => f.key === 'kind')!;
/** The page around the text shows these. */
const PLACE_OMIT = ['name', 'story', 'kind', 'buildStatus', 'status', 'residents', 'connections'];
/** With interactables written down, they come after the text and the lore instead of in the middle of the text. */
const TEXT_OMIT = [...PLACE_OMIT, 'hotspots'];
const HOTSPOTS = ['hotspots'];
const ONLY_HOTSPOTS = omitAllBut('locations', 'hotspots');
/** The flag and the "⋯" menu, for a host that has them in its own header. */
const TOOLS = ['flag', 'menu'];
export const BUILD = LOC.fields.find((f) => f.key === 'buildStatus')!;
const ROLES = COLLECTION_BY_KEY.items.fields.find((f) => f.key === 'role')?.options ?? [];
const PEOPLE: CollectionKey[] = ['characters'];

const IN_BEAT: Record<PlaceState, string> = { here: 'takes place here', inside: 'takes place around it', locked: 'has it locked', no: 'is somewhere else' };

/** The story from left to right, filled at the beats the place is part of. */
export function ReachStrip({ id, play }: { id: string; play: Playthrough }) {
  if (!play.tracked || !play.beats.length) return null;
  return (
    <span className="map-strip" role="img" aria-label={reachText(id, play)}>
      {play.beats.map((s, i) => {
        const state = placeState(id, s, play.tracked);
        return <span key={s.beat.id} className={cx('map-strip-bit', state === 'locked' ? 'is-locked' : state !== 'no' && 'is-open', i > 0 && s.act !== play.beats[i - 1].act && 'is-act')} {...tipProps(`${asString(s.beat.name)} ${IN_BEAT[state]}`)} />;
      })}
    </span>
  );
}

function Here({ title, icon, hue, action, children }: { title: string; icon: string; hue: Hue; action: ReactNode; children: ReactNode }) {
  return (
    <section className="map-here">
      <header className="row" data-hue={hue}><span className="hue-ink"><Icon name={icon} size="sm" /></span><span className="strong">{title}</span>{action}</header>
      {children}
    </section>
  );
}

export function PlaceBody({ id, play, contents = NOTHING, kids, ways, open, ownTools }: {
  id: string; play: Playthrough; contents?: Contents; kids: string[]; ways: WayPair[]; open: OpenSet;
  /** The host shows the flag and the "⋯" menu in its header, so the text does not end with them. */
  ownTools?: boolean;
}) {
  const index = useIndex();
  const entity = useEntity(id);
  const mine = useMemo(() => ways.filter((w) => w.a === id || w.b === id), [ways, id]);
  const listed = useMemo(() => [contents.people, contents.dialogues, contents.items, contents.interactables, contents.clues, contents.puzzles, contents.cinematics, contents.beats].flat(), [contents]);
  // Lore directly after the text; the lists in between show the text of what they hold themselves.
  const [lore, others] = useMemo(() => {
    const groups = connectionGroups(id, index, { except: listed });
    return [groups.filter((g) => g.type === 'lore'), groups.filter((g) => g.type !== 'lore')];
  }, [id, index, listed]);
  // A name in the text of the place: another place is picked on the map, what the page lists beside the text is opened
  // there, and anything else is shown on its own page.
  const body = useRef<HTMLDivElement>(null);
  const { pick: pickListed, reveal } = usePickListed(useMemo(() => [...lore, ...others], [lore, others]));
  const pick = useCallback((other: string) => {
    if (other === id) return;
    if (useBadger.getState().entities[other]?.type === 'locations') { showEntry(other); return; }
    if (!listed.includes(other)) { pickListed(other); return; }
    open.add([other]);
    // After the row has been told to open, so that what comes into view is the open row.
    window.setTimeout(() => body.current?.querySelector(`[data-entry="${CSS.escape(other)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 0);
  }, [id, listed, open, pickListed]);
  // Decided once, so that nothing moves away from under the first one being written.
  const [apart] = useState(() => !isEmpty(entity?.hotspots));
  // Every host leads with the picture of the place. A single picture without a caption is that one: the strip would show it a second time.
  const images = asRows<ImageRef>(entity?.images).filter((x) => asString(x.src));
  const pictured = images.length === 1 && !asString(images[0].caption);
  const omit = useMemo(() => [...(apart ? TEXT_OMIT : PLACE_OMIT), ...(pictured ? ['images'] : []), ...(ownTools ? TOOLS : [])], [apart, pictured, ownTools]);
  const onlySpots = useMemo(() => (ownTools ? [...ONLY_HOTSPOTS, ...TOOLS] : ONLY_HOTSPOTS), [ownTools]);
  if (!entity) return null;

  const make = (type: CollectionKey, preset: Preset) => { void quickCreate(type, preset).then((e) => { if (e && type !== 'locations') open.add([e.id]); }); };
  const row = (x: string, extra: Partial<Parameters<typeof EntryRow>[0]> = {}) => <EntryRow key={x} id={x} open={open.has(x)} onToggle={() => open.toggle(x)} {...extra} />;
  const plus = (label: string, run: () => void) => <IconButton icon="Plus" size="sm" label={label} onClick={run} />;
  const chipsFor = (x: string, key: string): ReactNode => asStrings(index.byId.get(x)?.[key]).map((b) => <EntityChip key={b} id={b} outline />);

  const addItem = () => make('items', { location: id });
  const addInteractable = () => make('interactables', { location: id });
  const addClue = () => make('clues', { foundAt: id });
  const addDialogue = () => make('dialogues', { location: id });
  const addPuzzle = () => make('puzzles', { location: id });
  const addCinematic = () => make('cinematics', cinematicPreset({ location: id, trigger: 'first-enter' }));
  const addBeat = () => make('beats', { locations: [id] });
  const addInside = () => make('locations', { parent: id });
  const residents = asStrings(entity.residents);
  const people = (trigger: (p: Parameters<Parameters<typeof EntityPicker>[0]['trigger']>[0]) => ReactNode) => (
    <EntityPicker multi to={PEOPLE} value={residents} createPreset={{ home: id }} onChange={(ids) => setList(id, 'residents', ids)} trigger={trigger} />
  );
  const none = {
    items: !contents.items.length, interactables: !contents.interactables.length, clues: !contents.clues.length, people: !contents.people.length, dialogues: !contents.dialogues.length,
    puzzles: !contents.puzzles.length, cinematics: !contents.cinematics.length, beats: !contents.beats.length,
  };

  return (
    <PickContext.Provider value={pick}>
    <div className="map-body" ref={body}>
      {/* What is written about the place, then what is there. Where there is room the two stand side by side. */}
      <div className="map-body-part">
        <EntitySheet id={id} omit={omit} marked={HOTSPOTS} dense afterText={lore.length > 0 && <ConnectionList groups={lore} of={id} reveal={reveal} />} />
        {apart && <EntitySheet id={id} omit={onlySpots} dense />}
        {!isEmpty(entity.links) && <LinksEditor value={entity.links} entityId={id} onChange={(links) => patchEntity(id, { links: links.length ? links : null })} />}
        <div className="map-reach">
          <span className="muted">{reachText(id, play)}</span>
          <ReachStrip id={id} play={play} />
        </div>
      </div>
      <div className="map-body-part">
        {mine.length > 0 && (
          <Here title="Ways from here" icon="Route" hue="slate" action={<AddWay id={id} trigger={(p) => <IconButton icon="Plus" size="sm" label="Add a way to another place" {...p} />} />}>
            <div className="map-ways">{mine.map((w) => <WayRows key={w.key} pair={w} />)}</div>
          </Here>
        )}
        {!none.people && (
          <Here title="Who is here" icon="UserRound" hue="peach" action={people((p) => <IconButton icon="Plus" size="sm" label="Add someone here" {...p} />)}>
            {contents.people.map((x) => row(x, {
              aside: residents.includes(x)
                ? <IconButton icon="X" size="sm" label={`${asString(index.byId.get(x)?.name)} is not here`} onClick={() => setList(id, 'residents', residents.filter((r) => r !== x))} />
                : <span className="meta">usually found here</span>,
            }))}
          </Here>
        )}
        {!none.dialogues && <Here title="Conversations" icon="MessagesSquare" hue="teal" action={plus('Add a dialogue here', addDialogue)}>{contents.dialogues.map((x) => row(x, { note: <>{chipsFor(x, 'character')}{asString(index.byId.get(x)?.beat) && <>from {chipsFor(x, 'beat')}</>}</> }))}</Here>}
        {!none.items && (
          <Here title="Items" icon="Package" hue="butter" action={plus('Add an item here', addItem)}>
            {contents.items.map((x) => {
              const role = asString(index.byId.get(x)?.role);
              return row(x, { quiet: role === 'flavor', aside: <OptionSelect label="Story role" placeholder="Role" value={role || undefined} options={ROLES} onChange={(v) => patch(x, { role: v ?? null })} /> });
            })}
          </Here>
        )}
        {!none.interactables && (
          <Here title="Interactables" icon="MousePointerClick" hue="teal" action={plus('Add a computer or another thing to use here', addInteractable)}>
            {contents.interactables.map((x) => row(x, { note: asString(index.byId.get(x)?.kind) || undefined }))}
          </Here>
        )}
        {!none.clues && <Here title="Clues" icon="Search" hue="coral" action={plus('Add a clue here', addClue)}>{contents.clues.map((x) => row(x))}</Here>}
        {!none.puzzles && <Here title="Puzzles" icon="Puzzle" hue="sky" action={plus('Add a puzzle here', addPuzzle)}>{contents.puzzles.map((x) => row(x, { note: asString(index.byId.get(x)?.beat) ? <>in {chipsFor(x, 'beat')}</> : undefined }))}</Here>}
        {!none.cinematics && <Here title={CINEMATIC.plural} icon={CINEMATIC.icon} hue={CINEMATIC.hue} action={plus('Cinematic here', addCinematic)}>{contents.cinematics.map((x) => row(x, { note: <CinematicNote id={x} at="place" /> }))}</Here>}
        {!none.beats && <Here title="Beats set here" icon="Workflow" hue="lavender" action={plus('Add a beat here', addBeat)}>{contents.beats.map((x) => row(x, { note: asString(index.byId.get(x)?.act) ? chipsFor(x, 'act') : undefined }))}</Here>}
        {kids.length > 0 && <Here title="Inside" icon="MapPin" hue="mint" action={plus('Add a place inside', addInside)}><div className="row wrap gap-1">{kids.map((x) => <EntityChip key={x} id={x} />)}</div></Here>}
        {others.length > 0 && <Here title="Connections" icon="Waypoints" hue="teal" action={null}><ConnectionList groups={others} of={id} reveal={reveal} /></Here>}
        <div className="row wrap gap-1">
          {none.people && people((p) => <Button size="sm" variant="ghost" icon="Plus" {...p}>Someone here</Button>)}
          {none.dialogues && <Button size="sm" variant="ghost" icon="Plus" onClick={addDialogue}>Dialogue</Button>}
          {none.items && <Button size="sm" variant="ghost" icon="Plus" onClick={addItem}>Item</Button>}
          {none.interactables && <Button size="sm" variant="ghost" icon="Plus" onClick={addInteractable}>Interactable</Button>}
          {none.clues && <Button size="sm" variant="ghost" icon="Plus" onClick={addClue}>Clue</Button>}
          {none.puzzles && <Button size="sm" variant="ghost" icon="Plus" onClick={addPuzzle}>Puzzle</Button>}
          {none.cinematics && <Button size="sm" variant="ghost" icon="Plus" onClick={addCinematic}>Cinematic here</Button>}
          {none.beats && <Button size="sm" variant="ghost" icon="Plus" onClick={addBeat}>Beat</Button>}
          {!mine.length && <AddWay id={id} trigger={(p) => <Button size="sm" variant="ghost" icon="Plus" {...p}>Way to another place</Button>} />}
          {!kids.length && <Button size="sm" variant="ghost" icon="Plus" onClick={addInside}>Place inside</Button>}
        </div>
      </div>
    </div>
    </PickContext.Provider>
  );
}

/** A place opened where it was picked: under its row of the grid, or under the diagram. */
export function PlacePanel({ id, play, contents, kids, ways, onClose }: { id: string; play: Playthrough; contents?: Contents; kids: string[]; ways: WayPair[]; onClose: () => void }) {
  const entity = useEntity(id);
  const open = useOpenSet('map.panel.open');
  if (!entity) return null;
  return (
    <div className="map-panel" data-hue="mint">
      <EntityArt id={id} shape="wide" className="map-art" />
      <div className="map-panel-main">
        <div className="map-panel-head">
          <div className="map-panel-name"><MarkdownEditor singleLine className="title" value={entity.name} label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
          <ReviewDot id={id} />
          <div className="en-aside">
            <FieldEditor def={KIND} value={entity.kind} placeholder="Kind" onChange={(v) => patchEntity(id, { kind: v ?? null })} />
            <FieldEditor def={BUILD} value={entity.buildStatus} placeholder="Build status" onChange={(v) => patchEntity(id, { buildStatus: v ?? null })} />
            <StatusSelect status={entity.status} onChange={(status) => patch(id, { status })} />
          </div>
          <span className="spacer" />
          <AgentFlag id={id} size="md" />
          <EntityActions id={id} size="md" />
          <IconButton icon="X" label="Close" onClick={onClose} />
        </div>
        <PlaceBody id={id} play={play} contents={contents} kids={kids} ways={ways} open={open} ownTools />
      </div>
    </div>
  );
}

/** The picked place under the diagram, across the whole width. The last one stays while the dock slides shut. */
export function PlaceDock({ id, children }: { id: string | undefined; children: (id: string) => ReactNode }) {
  const last = useRef(id);
  if (id) last.current = id;
  return (
    <Slide open={!!id} className="map-dock-slide">
      {last.current && <section className="map-dock" aria-label="Place"><div className="map-side-scroll">{children(last.current)}</div></section>}
    </Slide>
  );
}
