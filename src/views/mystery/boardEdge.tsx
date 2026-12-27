// The lines of the mystery board. Unlike the standard line, one of these can pass through the columns between its two
// cards without running behind a card, and its word stands where it can be read: beside the card the line runs into,
// or at the far point of a line that bows out.

import { memo } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, Position } from '@xyflow/react';
import type { Edge, EdgeProps, EdgeTypes } from '@xyflow/react';
import type { BadgerEdgeData } from '../../canvas/index.ts';
import { cx, remPx } from '../../lib/util.ts';
import { bow, pathOf, pointOn, through } from './routing.ts';
import type { Crossing } from './routing.ts';

export interface BoardLineData extends BadgerEdgeData {
  /** Level stretches through the columns in between, from left to right, in px (routeLines in layout.ts). */
  via?: Crossing[];
  /**
   * Where the word stands. `end`: beside the card the line runs into. `bow`: at the far point of a line that leaves
   * and arrives on the same side. `leg`: halfway along the last stretch of the line.
   */
  wordAt?: 'end' | 'bow' | 'leg';
  /**
   * How far above (less than 0) or below the middle of the card each end meets its edge, in px. Lines of different
   * kinds meet a card at different heights, so that they can be told apart there.
   */
  startDy?: number;
  endDy?: number;
  /** From the end of the word to the card it stands beside, in rem, when it has to be more than the arrow head needs. */
  wordGap?: number;
  /** A word that stands for several lines is lit when one of them is, and faint when all of them are. */
  wordOn?: boolean;
  wordDim?: boolean;
}
export type BoardLineType = Edge<BoardLineData, 'board'>;

/** How far a bow reaches out at least, and how much further between cards far apart (rem). */
const BOW = 4.25;
const BOW_MORE = 0.75;
/** Room a bow and its word take beside the column, for framing the board (rem). */
export const BOW_ROOM = 7;
/** From the end of a word to the card it stands beside: the arrow head fits in between (rem). */
const WORD_GAP = 0.75;
/** From one word to the next beside the same card, and so from the lines of one kind to those of the next (rem). */
export const WORD_ROW = 1.625;

const BoardLine = memo(function BoardLine({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerEnd }: EdgeProps<BoardLineType>) {
  const [startY, endY] = [sourceY + (data?.startDy ?? 0), targetY + (data?.endDy ?? 0)];
  let path: string;
  // Where the word goes when it stands on the line.
  let mid: { x: number; y: number };
  if (sourcePosition === targetPosition) {
    // Both ends on the same side of one column: out and back in a bow, instead of along the edges of the cards.
    const rem = remPx();
    const reach = (BOW + Math.min((Math.abs(endY - startY) / rem) * 0.03, BOW_MORE)) * rem;
    const curve = bow([sourceX, startY], [targetX, endY], sourcePosition === Position.Left ? Math.min(sourceX, targetX) - reach : Math.max(sourceX, targetX) + reach);
    path = pathOf([curve]);
    const [x, y] = pointOn(curve, 0.5);
    mid = { x, y };
  } else if (targetX > sourceX) {
    const line = through([sourceX, startY], (data?.via ?? []).filter((v) => v.from > sourceX && v.to < targetX), [targetX, endY]);
    path = pathOf(line);
    const [x, y] = pointOn(line[line.length - 1], 0.5);
    mid = { x, y };
  } else {
    const [curve, x, y] = getBezierPath({ sourceX, sourceY: startY, targetX, targetY: endY, sourcePosition, targetPosition });
    path = curve;
    mid = { x, y };
  }
  const hue = data?.hue;
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        interactionWidth={18}
        className={cx('cv-edge', `cv-edge-${data?.line ?? 'solid'}`, selected && 'is-selected', data?.dim && 'is-dim', hue && 'has-hue')}
        style={hue ? { stroke: `var(--${hue}-ink)` } : undefined}
      />
      {data?.label ? (
        <EdgeLabelRenderer>
          <div
            className={cx('cv-edge-label', (data.wordOn ?? selected) && 'is-selected', (data.wordDim ?? data.dim) && 'is-dim')}
            data-hue={hue}
            style={{
              transform: data.wordAt === 'end'
                ? `translate(calc(-100% - ${data.wordGap ?? WORD_GAP}rem), -50%) translate(${targetX}px, ${endY}px)`
                : `translate(-50%, -50%) translate(${mid.x}px, ${mid.y}px)`,
            }}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      ) : null}
    </>
  );
});

export const BOARD_EDGES: EdgeTypes = { board: BoardLine };
