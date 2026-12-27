// A beat in pictures, place by place: each place it happens in, with who is there and what there is to pick up,
// learn or solve. Each tile shows the entry's image, or a drawn stand-in until it has one. Choosing a tile opens
// the entry under the board.

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { coverOf, EntityActions, EntityArt, EntitySheet, MarkdownEditor, ReviewDot, Slide } from '../../entity/index.ts';
import type { EntityArtProps } from '../../entity/index.ts';
import { patchEntity, useBadger, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Badge, Icon, IconButton, tipProps } from '../../ui/index.ts';

export interface SceneTile {
  id: string;
  /** What it has to do with this beat, in a word or two. */
  note?: string;
  /** What it hangs together with, in one line: "needs the key, unlocks the gate". */
  relation?: string;
  /** One word beside the name that sets this picture apart from the others in its group. */
  tag?: string;
}

/** The name is at the top of the opened entry; the page around it already is the story line. */
const PICKED_OMIT = ['name', 'story'];

function Tile({ tile, shape, picked, onPick }: { tile: SceneTile; shape: NonNullable<EntityArtProps['shape']>; picked: boolean; onPick: (id: string) => void }) {
  const e = useEntity(tile.id);
  const marked = useBadger((s) => !!s.review[tile.id]);
  // Intel with no picture of its own borrows that of the thing that carries it, the person it comes from or the
  // place it is found at, as its card on the mystery board does.
  const item = useEntity(asString(e?.via) || undefined);
  const person = useEntity(asString(e?.source) || undefined);
  const place = useEntity(asString(e?.foundAt) || undefined);
  if (!e) return null;
  const borrowed = coverOf(e) ? undefined : [item, person, place].find((x) => !!coverOf(x));
  const name = asString(e.name) || tile.id;
  return (
    <div className={cx('scene-tile', `is-${shape}`, picked && 'is-picked', e.status === 'cut' && 'is-cut')} data-hue={COLLECTION_BY_KEY[e.type]?.hue ?? 'slate'} data-tile={tile.id}>
      {borrowed ? <EntityArt id={borrowed.id} shape={shape} fixed /> : <EntityArt id={tile.id} shape={shape} />}
      {/* On its own ground, so that it shows on a dark picture as well as on a light one. */}
      {marked && <span className="scene-dot"><ReviewDot id={tile.id} small /></span>}
      <button type="button" className="scene-name" aria-expanded={picked} onClick={() => onPick(tile.id)}>
        <span className="strong clamp-2">{name}</span>
        {tile.tag && <span><Badge>{tile.tag}</Badge></span>}
        {tile.note && <span className="meta clamp-2">{tile.note}</span>}
        {tile.relation && <span className="meta scene-relation" {...tipProps(tile.relation)}>{tile.relation}</span>}
      </button>
    </div>
  );
}

/** The place as a band across the board: its name over the left of its picture. What is there stands under it. */
function PlaceBar({ tile, picked, onPick }: { tile: SceneTile; picked: boolean; onPick: (id: string) => void }) {
  const e = useEntity(tile.id);
  const marked = useBadger((s) => !!s.review[tile.id]);
  if (!e) return null;
  return (
    <div className={cx('scene-bar', picked && 'is-picked', e.status === 'cut' && 'is-cut')} data-hue="mint" data-tile={tile.id}>
      <EntityArt id={tile.id} shape="wide" fixed />
      <button type="button" className="scene-bar-name" aria-expanded={picked} onClick={() => onPick(tile.id)}>
        <span className="label">Place</span>
        <span className="row gap-2"><span className="strong truncate">{asString(e.name) || tile.id}</span>{marked && <ReviewDot id={tile.id} small />}</span>
        {tile.note && <span className="meta truncate">{tile.note}</span>}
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

export function Scene({ blocks, noPlace, pick: asked }: {
  blocks: SceneBlock[];
  /** Shown where the place would be, when the beat is set nowhere yet. */
  noPlace?: ReactNode;
  /** A picture to open from outside. It opens every time this changes: `n` goes up when the same one is asked for again. */
  pick?: { id: string; n: number };
}) {
  const [picked, setPicked] = useState<string | null>(null);
  useEffect(() => { if (asked) setPicked(asked.id); }, [asked]);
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
            {/* The place heads its block across the whole width, so nothing is left empty beside it when the
                pictures under it run onto more rows. */}
            {b.place
              ? <PlaceBar tile={{ id: b.place, note: b.note }} picked={b.place === shown} onPick={pick} />
              : noPlace ?? <p className="scene-nowhere meta">What is here is tied to none of the beat's places.</p>}
            {/* Every group has a label line and pictures of one height, so a row lines up along its top and its names. */}
            <div className="scene-there">
              {group('NPCs', b.people, 'tall')}
              {group('Items & intel', b.things, 'square')}
              {group('Puzzles', b.puzzles, 'square')}
              {empty && <p className="meta scene-none">Nothing to find or do here yet.</p>}
            </div>
          </div>
        );
      })}
      <Slide open={!!shown}>{shown && <Picked key={shown} id={shown} onClose={() => setPicked(null)} />}</Slide>
    </section>
  );
}
