// The places as an indented tree. Every row can be read as it stands, opens downward into everything about
// the place, and can be dragged onto another place to move it inside.

import { Fragment, memo, useState } from 'react';
import type { DragEvent } from 'react';
import type { CollectionKey } from '../../../shared/types.ts';
import type { Playthrough } from '../../../shared/playthrough.ts';
import { EntityActions, EntityArt, EntityChip, FieldEditor, MarkdownEditor, quickCreate, ReviewDot, Slide, StatusSelect, useFlash } from '../../entity/index.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useEntity, useIndex } from '../../lib/store.ts';
import { asRows, asString, cx, isEmpty, plural } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { FocusSplit } from '../../shell/FocusControl.tsx';
import { CINEMATIC } from '../../story/cinematics.ts';
import { Button, Icon, IconButton, tipProps } from '../../ui/index.ts';
import { nameOf, patch } from '../walkthrough/data.ts';
import type { OpenSet } from '../walkthrough/Entry.tsx';
import { BUILD, KIND, PlaceBody, ReachStrip } from './PlaceBody.tsx';
import { inside, NOTHING, reachText } from './places.ts';
import type { Contents, PlaceTree as Tree, WayPair } from './places.ts';

interface Shared {
  tree: Tree;
  play: Playthrough;
  contents: Map<string, Contents>;
  ways: WayPair[];
  open: OpenSet;
  /** Places whose nested places are folded away. */
  folded: OpenSet;
  /** Not a match for the filters: shown only because something inside it is. */
  dim: Set<string>;
  /** 2 = neither the place nor anything inside it has to do with the focus. */
  focusRank: (id: string) => number;
  /** The line above the places that are out. */
  focusRest: string;
  drag: string;
  setDrag: (id: string) => void;
}

/** What is at a place, counted in words. The names appear on hover. */
export function PlaceCounts({ id, contents, noPeople }: { id: string; contents: Contents; noPeople?: boolean }) {
  const index = useIndex();
  const entity = useEntity(id);
  const names = (ids: string[]) => ids.map((x) => nameOf(index, x)).join(', ');
  const spots = asRows(entity?.hotspots).map((h) => asString(h.name)).filter(Boolean).join(', ');
  const marks = [
    { icon: 'UserRound', hue: 'peach', n: noPeople ? 0 : contents.people.length, what: plural(contents.people.length, 'person', 'people'), names: names(contents.people) },
    { icon: 'MessagesSquare', hue: 'teal', n: contents.dialogues.length, what: plural(contents.dialogues.length, 'conversation'), names: names(contents.dialogues) },
    { icon: 'Package', hue: 'butter', n: contents.items.length, what: plural(contents.items.length, 'item'), names: names(contents.items) },
    { icon: 'Search', hue: 'coral', n: contents.clues.length, what: plural(contents.clues.length, 'clue'), names: names(contents.clues) },
    { icon: 'Puzzle', hue: 'sky', n: contents.puzzles.length, what: plural(contents.puzzles.length, 'puzzle'), names: names(contents.puzzles) },
    { icon: CINEMATIC.icon, hue: CINEMATIC.hue, n: contents.cinematics.length, what: plural(contents.cinematics.length, 'cinematic'), names: names(contents.cinematics) },
    { icon: 'MousePointerClick', hue: 'teal', n: contents.interactables.length, what: plural(contents.interactables.length, 'interactable'), names: names(contents.interactables) },
    { icon: 'Eye', hue: 'mint', n: contents.hotspots, what: plural(contents.hotspots, 'small thing'), names: spots },
    { icon: 'Workflow', hue: 'lavender', n: contents.beats.length, what: plural(contents.beats.length, 'beat'), names: names(contents.beats) },
  ].filter((m) => m.n > 0);
  if (!marks.length) return null;
  return <span className="map-counts">{marks.map((m) => <span key={m.icon} className="map-count" data-hue={m.hue} {...tipProps(m.names)}><Icon name={m.icon} size="sm" />{m.what}</span>)}</span>;
}

const TYPE = 'application/x-badger-place';
const TYPES: CollectionKey[] = ['locations'];

const PlaceRow = memo(function PlaceRow({ id, ...s }: { id: string } & Shared) {
  const entity = useEntity(id);
  const flash = useFlash(id);
  const index = useIndex();
  const [over, setOver] = useState(false);
  if (!entity) return null;
  const contents = s.contents.get(id) ?? NOTHING;
  const kids = s.tree.kids.get(id) ?? [];
  const open = s.open.has(id);
  const folded = s.folded.has(id);
  const name = asString(entity.name) || id;
  const accepts = !!s.drag && s.drag !== id && s.tree.parent.get(s.drag) !== id && !inside(s.tree, s.drag).includes(id);
  const faded = s.focusRank(id) === 2 && !(over && accepts);
  const text = (key: 'summary' | 'atmosphere') => (isEmpty(entity[key]) ? null : (
    <MarkdownEditor value={entity[key]} label={key === 'summary' ? 'Summary' : 'Atmosphere'} onChange={(v) => patchEntity(id, { [key]: v.trim() ? v : null })} />
  ));

  return (
    <li className="map-item">
      <div
        className={cx('en-row map-row', open && 'is-open', over && accepts && 'is-over', faded ? 'is-unfocused' : s.dim.has(id) && 'is-dim', s.drag === id && 'is-dragged', flash && 'flash')} data-hue="mint" data-place={id}
        onDragOver={(e) => { if (!accepts) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!over) setOver(true); }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); }}
        onDrop={(e) => { setOver(false); if (!accepts) return; e.preventDefault(); patch(s.drag, { parent: id }); s.setDrag(''); if (folded) s.folded.remove([id]); }}
      >
        {/* The picture leads the row, as on the list pages; the name and what is read of the place stand beside it. */}
        <div className="map-row-top">
          <span
            className="map-grip" draggable title="Drag onto another place to move it inside"
            onDragStart={(e: DragEvent<HTMLElement>) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData(TYPE, id);
              const row = e.currentTarget.closest('.map-row');
              if (row) e.dataTransfer.setDragImage(row, 12, 12);
              // Changing the page inside dragstart cancels the drag in Chromium.
              setTimeout(() => s.setDrag(id), 0);
            }}
            onDragEnd={() => s.setDrag('')}
          ><Icon name="GripVertical" size="sm" /></span>
          <button type="button" className="en-toggle" aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${name}`} onClick={() => s.open.toggle(id)}>
            <Icon name="ChevronRight" size="sm" className="en-chevron" />
          </button>
          {/* While the row is open a picture can be added here, since a single picture is not shown a second time below. */}
          <EntityArt id={id} shape="wide" fixed={!open} className="map-art" />
          <div className="map-row-main">
            <div className="en-head">
              {open
                ? <div className="en-rename"><MarkdownEditor singleLine value={entity.name} label="Name" placeholder="Name" className="title" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
                : <button type="button" className="en-toggle" onClick={() => s.open.toggle(id)}><span className="en-name title">{name}</span></button>}
              <ReviewDot id={id} />
              <div className="en-aside">
                <FieldEditor def={KIND} value={entity.kind} placeholder="Kind" onChange={(v) => patchEntity(id, { kind: v ?? null })} />
                <FieldEditor def={BUILD} value={entity.buildStatus} placeholder="Build status" onChange={(v) => patchEntity(id, { buildStatus: v ?? null })} />
                <StatusSelect status={entity.status} onChange={(status) => patch(id, { status })} />
              </div>
              <span className="spacer" />
              <span className="row gap-1 map-tools">
                <EntityActions id={id} />
                <IconButton icon="Plus" size="sm" label="Add a place inside" onClick={() => { s.folded.remove([id]); void quickCreate('locations', { parent: id }); }} />
                <IconButton icon="Maximize2" size="sm" label="Open full view" onClick={() => openEntity(id)} />
              </span>
            </div>
            <Slide open={!open}>
              <div className="map-read">
                {text('summary')}
                {text('atmosphere') && <div className="map-excerpt">{text('atmosphere')}</div>}
                <div className="map-line meta">
                  {asString(entity.tier) && <span>{asString(entity.tier)}</span>}
                  {contents.people.map((p) => <EntityChip key={p} id={p} outline />)}
                  <PlaceCounts id={id} contents={contents} noPeople />
                  <span className="map-line-reach"><ReachStrip id={id} play={s.play} />{reachText(id, s.play)}</span>
                </div>
              </div>
            </Slide>
            <Slide open={open}><div className="en-in"><PlaceBody id={id} play={s.play} contents={contents} kids={kids} ways={s.ways} open={s.open} /></div></Slide>
          </div>
        </div>
        {kids.length > 0 && (
          <button type="button" className="map-fold meta" aria-expanded={!folded} onClick={() => s.folded.toggle(id)}>
            <Icon name={folded ? 'ChevronRight' : 'ChevronDown'} size="sm" />{folded ? `${kids.length} inside: ${kids.map((k) => nameOf(index, k)).join(', ')}` : `${kids.length} inside`}
          </button>
        )}
      </div>
      {kids.length > 0 && <Slide open={!folded}><Level ids={kids} {...s} /></Slide>}
    </li>
  );
});

function Level({ ids, top, ...s }: { ids: string[]; top?: boolean } & Shared) {
  // The places not in focus are sorted last.
  const cut = top ? ids.findIndex((id) => s.focusRank(id) === 2) : -1;
  return (
    <ul className={cx('map-level', !top && 'is-nested')}>
      {ids.map((id, i) => <Fragment key={id}>{i > 0 && i === cut && <li><FocusSplit text={s.focusRest} /></li>}<PlaceRow id={id} {...s} /></Fragment>)}
    </ul>
  );
}

export function PlaceTree(props: Omit<Shared, 'drag' | 'setDrag'>) {
  const [drag, setDrag] = useState('');
  const [over, setOver] = useState(false);
  const toTop = !!drag && props.tree.parent.has(drag);
  return (
    <div className="map-tree">
      {toTop && (
        <div className="map-top-slot"><div className={cx('map-top', over && 'is-over')}
          onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (!over) setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); patch(drag, { parent: null }); setDrag(''); }}
        >Move out to the top level</div></div>
      )}
      <Level top ids={props.tree.roots} {...props} drag={drag} setDrag={setDrag} />
      <div><Button variant="ghost" size="sm" icon="Plus" onClick={() => { void quickCreate('locations'); }}>Add place</Button></div>
      <DeletedLine types={TYPES} />
    </div>
  );
}
