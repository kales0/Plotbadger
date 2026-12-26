// A beat in pictures: where it is, who is there, and what there is to pick up or learn. Each tile shows the
// entry's image, or a drawn stand-in until it has one. Choosing a tile opens the entry under the board.

import { useState } from 'react';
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
        <span className="strong">{name}</span>
        {tile.note && <span className="meta">{tile.note}</span>}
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

export function Scene({ places, people, things }: { places: SceneTile[]; people: SceneTile[]; things: SceneTile[] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const all = [...places, ...people, ...things];
  if (!all.length) return null;
  const shown = picked && all.some((t) => t.id === picked) ? picked : null;
  const pick = (id: string) => setPicked(id === shown ? null : id);
  const group = (label: string, tiles: SceneTile[], shape: NonNullable<EntityArtProps['shape']>) => tiles.length > 0 && (
    <div className={cx('scene-group', `is-${shape}`)}>
      <p className="label scene-label">{label}</p>
      <div className="scene-tiles">{tiles.map((t) => <Tile key={t.id} tile={t} shape={shape} picked={t.id === shown} onPick={pick} />)}</div>
    </div>
  );
  return (
    <section className="scene" aria-label="This beat in pictures">
      <div className="scene-board">
        {group('Places', places, 'wide')}
        {group('NPCs', people, 'tall')}
        {group('Items & intel', things, 'square')}
      </div>
      <Slide open={!!shown}>{shown && <Picked key={shown} id={shown} onClose={() => setPicked(null)} />}</Slide>
    </section>
  );
}
