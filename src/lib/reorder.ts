// Drag-to-reorder for vertical lists, with arrow keys on the handle as the keyboard equivalent.

import { useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';

export function useReorder(move: (from: number, to: number) => unknown, count: number) {
  const [from, setFrom] = useState(-1);
  const [over, setOver] = useState(-1);
  const reset = () => { setFrom(-1); setOver(-1); };
  return {
    /** Spread on the grip button. */
    handle: (i: number) => ({
      draggable: true,
      'aria-label': 'Reorder: drag, or press the up and down arrow keys',
      onDragStart: (e: DragEvent<HTMLElement>) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('application/x-badger-row', String(i));
        const row = e.currentTarget.closest('[data-row]');
        if (row) e.dataTransfer.setDragImage(row, 12, 12);
        setFrom(i);
      },
      onDragEnd: reset,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        const to = i + (e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0);
        if (to === i || to < 0 || to >= count) return;
        e.preventDefault();
        move(i, to);
      },
    }),
    /** Spread on the row element. */
    row: (i: number) => ({
      'data-row': i,
      'data-dragging': from === i || undefined,
      'data-drop': from >= 0 && over === i && from !== i ? (from < i ? 'after' : 'before') : undefined,
      onDragOver: (e: DragEvent<HTMLElement>) => {
        if (from < 0) return;
        e.preventDefault();
        e.stopPropagation();
        e.dataTransfer.dropEffect = 'move';
        if (over !== i) setOver(i);
      },
      onDrop: (e: DragEvent<HTMLElement>) => {
        if (from < 0) return;
        e.preventDefault();
        e.stopPropagation();
        move(from, i);
        reset();
      },
    }),
  };
}
