// The drawn figure that stands in for a character without a picture, and the small tile that shows it in a row.
// Which figure and which colour is decided in standIn.ts; the drawings are in silhouetteShapes.ts.

import { useId } from 'react';
import type { CSSProperties } from 'react';
import type { Entity, Hue } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { useBadger } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { IconTile } from '../ui/Chip.tsx';
import { coverOf } from './cover.ts';
import { drawingOf, SILHOUETTE_BOX, SILHOUETTE_FLIP } from './silhouetteShapes.ts';
import type { SilhouetteStroke } from './silhouetteShapes.ts';
import { standInHue, standInOf, standInOrder } from './standIn.ts';

const paint = (s: SilhouetteStroke, colour: string, key: number) => (s.width
  ? <path key={key} d={s.d} fill="none" stroke={colour} strokeWidth={s.width} strokeLinecap="round" strokeLinejoin="round" transform={s.flip ? SILHOUETTE_FLIP : undefined} />
  : <path key={key} d={s.d} fill={colour} fillRule="evenodd" transform={s.flip ? SILHOUETTE_FLIP : undefined} />);

/** One drawing, in the colour of the text around it. It keeps its shape and stands on the bottom edge of its box. */
export function Silhouette({ shape, className }: { shape: string; className?: string }) {
  const mask = `sil${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const { body, cut, over } = drawingOf(shape);
  const { width, height } = SILHOUETTE_BOX;
  return (
    <svg className={cx('sil', className)} viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMax meet" aria-hidden focusable="false">
      {cut.length > 0 && (
        <mask id={mask} maskUnits="userSpaceOnUse" x={-10} y={-10} width={width + 20} height={height + 20}>
          <rect x={-10} y={-10} width={width + 20} height={height + 20} fill="#fff" />
          {cut.map((s, i) => paint(s, '#000', i))}
        </mask>
      )}
      <g mask={cut.length > 0 ? `url(#${mask})` : undefined}>{body.map((s, i) => paint(s, 'currentColor', i))}</g>
      {over.map((s, i) => paint(s, 'currentColor', i))}
    </svg>
  );
}

const hues = new WeakMap<readonly Entity[], Map<string, number>>();

/** The colours of a project's characters. The index hands out a new list whenever an entry changes, so they are worked out once per list. */
function huesOf(characters: readonly Entity[]): Map<string, number> {
  let map = hues.get(characters);
  if (!map) {
    const order = standInOrder(characters);
    map = new Map(order.map((x) => [x, standInHue(x, order)]));
    hues.set(characters, map);
  }
  return map;
}

/**
 * The colour of a character's stand-in, as an angle on the colour wheel: its own among the characters of the
 * project, the same on every page. `ownHue` turns it into what an element needs to be drawn in it.
 */
export function useStandInHue(id: string | undefined): number {
  // The selector answers with the hue itself, so a change elsewhere in the project does not redraw the picture.
  return useBadger((s) => (id ? huesOf(s.index.byType.characters ?? NOBODY).get(id) ?? standInHue(id) : 0));
}

/** The attributes that give an element a colour of its own: the four --hue-* variables then follow the angle (tokens.css). */
export const ownHue = (angle: number): { 'data-hue': 'own'; style: CSSProperties } => ({ 'data-hue': 'own', style: { '--own-h': angle } as CSSProperties });
const NOBODY: readonly Entity[] = [];

/**
 * The small square that leads a row: a character's picture, or its drawn stand-in in its own colour until it has one.
 * Any other entry gets the icon of its collection, as `IconTile` draws it; `hue` then overrides the collection's.
 * `className` gives a character's square its size where the host has a class for its pictures.
 */
export function EntityTile({ entity, size = 'sm', hue, className }: { entity: Entity; size?: 'sm' | 'md' | 'lg'; hue?: Hue; className?: string }) {
  const person = entity.type === 'characters';
  const own = useStandInHue(person ? entity.id : undefined);
  const def = COLLECTION_BY_KEY[entity.type];
  if (!person) return <IconTile icon={def?.icon ?? 'Circle'} hue={hue ?? def?.hue} size={size} />;
  const cover = coverOf(entity);
  return (
    <span className={cx('ent-tile', className ?? `ui-tile is-${size}`)} {...ownHue(own)}>
      {cover ? <img src={cover} alt="" loading="lazy" draggable={false} /> : <Silhouette shape={standInOf(entity)} />}
    </span>
  );
}
