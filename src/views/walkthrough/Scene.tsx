// A beat in pictures, place by place: each place it happens in, with who is there and what there is to pick up,
// learn or solve. Each tile shows the entry's image, or a drawn stand-in until it has one. Choosing a tile opens
// the entry under the board.

import { useState } from 'react';
import type { ReactNode } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { EntityActions, EntityArt, EntitySheet, MarkdownEditor, ReviewDot, Slide } from '../../entity/index.ts';
import type { EntityArtProps } from '../../entity/index.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Icon, IconButton } from '../../ui/index.ts';

export interface SceneTile {
  id: string;
  /** What it has to do with this beat, in a word or two. */
  note?: string;
}

/** The name is at the top of the opened entry; the page around it already is the story line. */
const PICKED_OMIT = ['name', 'story'];

function Tile({ tile, shape, picked, onPick }: { tile: SceneTile; shape: NonNullable<EntityArtProps['shape']>; picked: boolean; onPick: (id: string) => void }) {
  const e = useEntity(tile.id);
  if (!e) return null;
  const name = asString(e.name) || tile.id;
  return (
    <div className={cx('scene-tile', `is-${shape}`, picked && 'is-picked', e.status === 'cut' && 'is-cut')} data-hue={COLLECTION_BY_KEY[e.type]?.hue ?? 'slate'}>
      <EntityArt id={tile.id} shape={shape} />
      <button type="button" className="scene-name" aria-expanded={picked} onClick={() => onPick(tile.id)}>
        <span className="strong clamp-2">{name}</span>
        {tile.note && <span className="meta clamp-2">{tile.note}</span>}
      </button>
    </div>
  );
}

function Picked({ id, onClose }: { id: string; onClose: () => void }) {
  const e = useEntity(id);
  if (!e) return null;
  const def = COLLECTION_BY_KEY[e.type];
  return (
    <div className="scene-picked" data-hue={def?.hue ?? 'slate'}>
      <header className="row gap-2">
        <span className="scene-picked-icon"><Icon name={def?.icon ?? 'Circle'} /></span>
        <div className="grow"><MarkdownEditor singleLine value={e.name} className="title" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
        <ReviewDot id={id} />
        <EntityActions id={id} />
        <IconButton icon="X" size="sm" label="Close" onClick={onClose} />
      </header>
      <EntitySheet id={id} omit={PICKED_OMIT} dense />
    </div>
  );
}

/** One place of the beat with what is there, or (without a place) what is tied to no place. */
export interface SceneBlock {
  place?: string;
  note?: string;
  people: SceneTile[];
  things: SceneTile[];
  puzzles: SceneTile[];
}

/** A row of small pictures, for places that are within reach without being where the beat is set. */
export function PlaceStrip({ ids, onPick }: { ids: string[]; onPick: (id: string) => void }) {
  return <div className="scene-strip">{ids.map((x) => <Tile key={x} tile={{ id: x }} shape="wide" picked={false} onPick={onPick} />)}</div>;
}

export function Scene({ blocks, noPlace }: { blocks: SceneBlock[]; /** Shown where the place would be, when the beat is set nowhere yet. */ noPlace?: ReactNode }) {
  const [picked, setPicked] = useState<string | null>(null);
  const all = blocks.flatMap((b) => [...(b.place ? [b.place] : []), ...[...b.people, ...b.things, ...b.puzzles].map((t) => t.id)]);
  if (!all.length && !noPlace) return null;
  const shown = picked && all.includes(picked) ? picked : null;
  const pick = (id: string) => setPicked(id === shown ? null : id);
  const group = (label: string, tiles: SceneTile[], shape: NonNullable<EntityArtProps['shape']>) => tiles.length > 0 && (
    <div className={cx('scene-group', `is-${shape}`)}>
      <p className="label scene-label">{label}</p>
      <div className="scene-tiles">{tiles.map((t) => <Tile key={t.id} tile={t} shape={shape} picked={t.id === shown} onPick={pick} />)}</div>
    </div>
  );
  return (
    <section className="scene" aria-label="This beat in pictures">
      {blocks.map((b) => {
        const empty = b.people.length + b.things.length + b.puzzles.length === 0;
        return (
          <div key={b.place ?? '-'} className="scene-place">
            {/* Every group has a label line and pictures of one height, so the row lines up along its top and its names. */}
            <div className="scene-group is-wide">
              <p className="label scene-label">{b.place || noPlace ? 'Place' : 'No place'}</p>
              {b.place
                ? <Tile tile={{ id: b.place, note: b.note }} shape="wide" picked={b.place === shown} onPick={pick} />
                : noPlace ?? <p className="scene-nowhere meta">What is here is tied to none of the beat's places.</p>}
            </div>
            {/* What is there keeps to the right of the place, and wraps there when it does not fit on one line. */}
            <div className="scene-there">
              {group('NPCs', b.people, 'tall')}
              {group('Items & intel', b.things, 'square')}
              {group('Puzzles', b.puzzles, 'square')}
              {empty && <div className="scene-group"><p className="label scene-label" aria-hidden>&nbsp;</p><p className="meta scene-none">Nothing to find or do here yet</p></div>}
            </div>
          </div>
        );
      })}
      <Slide open={!!shown}>{shown && <Picked key={shown} id={shown} onClose={() => setPicked(null)} />}</Slide>
    </section>
  );
}
