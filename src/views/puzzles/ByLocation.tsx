// The same puzzles by where they happen: places nested in places, each with its puzzles underneath.
// A puzzle opens in place; drag one onto another place to move it there.

import { Fragment, memo, useCallback, useMemo, useState } from 'react';
import type { DragEvent } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { EntityActions, EntityChip, quickCreate, ReviewDot, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';
import { Slide } from '../../entity/Slide.tsx';
import { useFocusLevel, useViewFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { openEntity } from '../../lib/router.ts';
import { useCollection } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { focusRows, FocusSplit } from '../../shell/FocusControl.tsx';
import { Badge, Icon, IconButton, OptionSelect } from '../../ui/index.ts';
import { DocName, FoldButton } from '../mystery/Doc.tsx';
import { Warnings } from '../mystery/linkKit.tsx';
import { setField } from './actions.ts';
import { DIFFICULTIES } from './model.ts';
import type { PuzzleInfo, PuzzleMap } from './model.ts';
import { opensOf, PuzzleSheet } from './PuzzleSheet.tsx';

const DRAG = 'application/x-badger-puzzle';
const TYPES: CollectionKey[] = ['puzzles'];

export const PuzzleRow = memo(function PuzzleRow({ p, all, open, onToggle }: { p: PuzzleInfo; all: Map<string, PuzzleInfo>; open: boolean; onToggle: (id: string) => void }) {
  const { e } = p;
  const flash = useFlash(e.id);
  const faded = useFocusLevel(e.id) === 'out';
  const goal = usePlainText(asString(e.goal));
  const summary = usePlainText(asString(e.summary));
  const needs = [...p.items, ...p.after];
  const opens = opensOf(p, all);
  return (
    <article className={cx('puz-row', open && 'is-open', faded && 'is-unfocused', flash && 'flash')} data-hue="sky">
      <header className="puz-row-head" draggable={!open}
        onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData(DRAG, e.id); }}
        onClick={(ev) => { if (!(ev.target as Element).closest('button, a, textarea, input, [role=textbox]')) onToggle(e.id); }}>
        <FoldButton open={open} name={asString(e.name)} onClick={() => onToggle(e.id)} />
        <div className="grow stack gap-1">
          <div className="row wrap gap-2">
            {open ? <div className="puz-row-name"><DocName e={e} className="title" /></div> : <button type="button" className="puz-row-name title" onClick={() => onToggle(e.id)}>{asString(e.name) || e.id}</button>}
            <ReviewDot id={e.id} />
            {!open && (
              <>
                <StatusSelect status={e.status} onChange={(status) => setField(e.id, 'status', status)} />
                {p.beat && <EntityChip id={p.beat} />}
                {!!e.difficulty && <OptionSelect value={asString(e.difficulty)} options={DIFFICULTIES} label="Difficulty" onChange={(v) => setField(e.id, 'difficulty', v)} />}
              </>
            )}
          </div>
          {!open && goal && <p>{goal}</p>}
          {!open && summary && <p className="muted clamp-3">{summary}</p>}
          {!open && (needs.length > 0 || opens.length > 0) && (
            <div className="row wrap gap-1">
              {needs.length > 0 && <span className="doc-label">needs</span>}
              {needs.map((x) => <EntityChip key={x} id={x} />)}
              {opens.length > 0 && <span className="doc-label">unlocks</span>}
              {opens.map((x) => <EntityChip key={x} id={x} />)}
            </div>
          )}
          {!open && <Warnings reasons={p.warnings} />}
        </div>
        <EntityActions id={e.id} className="ent-quiet is-over is-top" />
        <IconButton icon="PanelRight" size="sm" label="Open in panel" className="ent-quiet" onClick={() => openEntity(e.id)} />
      </header>
      <Slide open={open}><div className="puz-row-body"><PuzzleSheet p={p} all={all} /></div></Slide>
    </article>
  );
});

interface Place { loc: Entity | null; puzzles: PuzzleInfo[]; inside: Place[]; total: number; /** Best rank in the story focus of the place, its puzzles and what is inside it. */ rank: number }

function buildPlaces(locations: Entity[], shown: PuzzleInfo[], everyPlace: boolean, focus: StoryFocus): Place[] {
  const live = locations.filter((l) => l.status !== 'cut');
  const byId = new Map(live.map((l) => [l.id, l]));
  const children = new Map<string, Entity[]>();
  for (const l of live) {
    const parent = asString(l.parent);
    // A place inside itself, however indirectly, would never be reached from the top: show it at the top instead.
    const seen = new Set([l.id]);
    let up = parent;
    while (up && byId.has(up) && !seen.has(up)) { seen.add(up); up = asString(byId.get(up)!.parent); }
    const key = byId.has(parent) && !seen.has(up) ? parent : '';
    children.set(key, [...(children.get(key) ?? []), l]);
  }
  const at = new Map<string, PuzzleInfo[]>();
  for (const p of shown) { const key = p.location && byId.has(p.location) ? p.location : ''; at.set(key, [...(at.get(key) ?? []), p]); }
  const byFocus = (list: Place[]): Place[] => (focus.active ? [...list].sort((a, b) => a.rank - b.rank) : list);
  const build = (key: string): Place[] => byFocus((children.get(key) ?? []).map((loc) => {
    const inside = build(loc.id);
    const puzzles = at.get(loc.id) ?? [];
    const rank = Math.min(focus.rank(loc.id), ...puzzles.map((p) => focus.rank(p.id)), ...inside.map((x) => x.rank));
    return { loc, puzzles, inside, total: puzzles.length + inside.reduce((n, x) => n + x.total, 0), rank };
  }).filter((x) => everyPlace || x.total > 0));
  const loose = at.get('') ?? [];
  const homeless: Place[] = loose.length || !live.length ? [{ loc: null, puzzles: loose, inside: [], total: loose.length, rank: Math.min(2, ...loose.map((p) => focus.rank(p.id))) }] : [];
  return byFocus([...build(''), ...homeless]);
}

interface PlaceProps { place: Place; depth: number; all: Map<string, PuzzleInfo>; open: string[]; onToggle: (id: string) => void; shut: string[]; onShut: (id: string) => void }

function PlaceBlock({ place, depth, all, open, onToggle, shut, onShut }: PlaceProps) {
  const { loc } = place;
  const focus = useViewFocus();
  const key = loc?.id ?? '';
  const flash = useFlash(loc?.id);
  const text = usePlainText(asString(loc?.summary));
  const [over, setOver] = useState(false);
  const isOpen = !shut.includes(key);
  const onDrop = (ev: DragEvent) => {
    const id = ev.dataTransfer.getData(DRAG);
    setOver(false);
    if (!id) return;
    ev.preventDefault();
    if ((all.get(id)?.location ?? '') !== key) setField(id, 'location', key || null);
  };
  const name = loc ? asString(loc.name) || loc.id : 'No location';
  return (
    <section className="puz-place" data-hue="mint">
      <div
        className={cx('puz-place-own', over && 'is-over')}
        onDragOver={(ev) => { if (!ev.dataTransfer.types.includes(DRAG)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; setOver(true); }}
        onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget as Node | null)) setOver(false); }}
        onDrop={onDrop}
      >
        <header className={cx('puz-place-head', focus.active && place.rank === 2 && 'is-unfocused', flash && 'flash')}>
          <FoldButton open={isOpen} name={name} onClick={() => onShut(key)} />
          <span className="hue-ink"><Icon name="MapPin" /></span>
          {loc ? <button type="button" className={cx('puz-place-name', depth === 0 && 'title')} onClick={() => showEntry(loc.id)}>{name}</button> : <span className="title muted">{name}</span>}
          {place.total > 0 && <Badge>{place.total}</Badge>}
          <IconButton icon="Plus" size="sm" label="Puzzle here" onClick={() => { void createPuzzle(loc?.id, onToggle); }} />
          <span className="meta truncate grow">{text}</span>
          {loc && <EntityActions id={loc.id} className="ent-quiet is-over" />}
        </header>
        <Slide open={isOpen && place.puzzles.length > 0}>
          <div className="puz-rows">{focusRows(place.puzzles, focus, (p) => <PuzzleRow key={p.id} p={p} all={all} open={open.includes(p.id)} onToggle={onToggle} />)}</div>
        </Slide>
      </div>
      {place.inside.length > 0 && (
        <Slide open={isOpen}>
          <div className="puz-inside">{place.inside.map((x) => <PlaceBlock key={x.loc!.id} place={x} depth={depth + 1} all={all} open={open} onToggle={onToggle} shut={shut} onShut={onShut} />)}</div>
        </Slide>
      )}
    </section>
  );
}

async function createPuzzle(location: string | undefined, onMade: (id: string) => void): Promise<void> {
  const e = await quickCreate('puzzles', location ? { location } : {});
  if (e) onMade(e.id);
}

export type PuzzleSort = 'story' | 'name' | 'difficulty';

export function ByLocation({ m, shown, sort, everyPlace, open, setOpen, shut, setShut }: {
  m: PuzzleMap; shown: PuzzleInfo[]; sort: PuzzleSort; everyPlace: boolean; open: string[]; setOpen: (ids: string[]) => void; shut: string[]; setShut: (ids: string[]) => void;
}) {
  const locations = useCollection('locations');
  const focus = useViewFocus();
  const places = useMemo(() => {
    const list = [...shown];
    const hard = (p: PuzzleInfo) => { const i = DIFFICULTIES.findIndex((d) => d.value === p.e.difficulty); return i < 0 ? 99 : i; };
    if (sort === 'name') list.sort((a, b) => asString(a.e.name).localeCompare(asString(b.e.name)));
    if (sort === 'difficulty') list.sort((a, b) => hard(a) - hard(b));
    return buildPlaces(locations, focus.sort(list), everyPlace, focus);
  }, [locations, shown, sort, everyPlace, focus]);
  const cut = focus.active ? places.findIndex((x) => x.rank === 2) : -1;
  const toggle = useCallback((id: string) => setOpen(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]), [open, setOpen]);
  const onShut = useCallback((id: string) => setShut(shut.includes(id) ? shut.filter((x) => x !== id) : [...shut, id]), [shut, setShut]);
  return (
    <div className="view-body">
      <div className="puz-places">
        {places.map((x, i) => <Fragment key={x.loc?.id ?? 'none'}>{i > 0 && i === cut && <FocusSplit text={focus.rest} />}<PlaceBlock place={x} depth={0} all={m.puzzles} open={open} onToggle={toggle} shut={shut} onShut={onShut} /></Fragment>)}
        <DeletedLine types={TYPES} />
      </div>
    </div>
  );
}
