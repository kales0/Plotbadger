// Keeps the picked card of a canvas in sight, above whatever has opened under the canvas. Lives inside BadgerCanvas.

import { useEffect } from 'react';
import { useReactFlow, useStoreApi } from '@xyflow/react';
import { useRemPx } from './layout.ts';

export interface KeepInViewProps {
  /** The picked card. Nothing moves while there is none. */
  id: string | null | undefined;
  /**
   * `up`: the picture only ever moves up, to clear what opened under it. Without it the picture moves the
   * nearest way on both axes, and a card that is out of sight altogether comes to the middle.
   */
  only?: 'up';
  /** Of a card taller than the room, this much of its top is kept in view. Rem at full size. */
  head?: number;
  /** Room kept clear above and below the card, in rem: for a toolbar over it, or buttons at the foot of the canvas. */
  above?: number;
  below?: number;
}

interface Room { top: number; bottom: number; left: number; right: number }

/**
 * The part of the canvas that shows. The canvas keeps a least height, so on a low window what is around it cuts it off.
 * `floor` is where the canvas would end if nothing had opened under it: the foot of the stage it shares with a dock.
 */
function shownPart(pane: Element): { room: Room; cutBy: Element | undefined; floor: number } {
  const r = pane.getBoundingClientRect();
  const room = { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
  let cutBy: Element | undefined;
  for (let el = pane.parentElement; el; el = el.parentElement) {
    const style = getComputedStyle(el);
    const [down, across] = [style.overflowY !== 'visible', style.overflowX !== 'visible'];
    if (!down && !across) continue;
    cutBy ??= el;
    const b = el.getBoundingClientRect();
    if (down) { room.top = Math.max(room.top, b.top); room.bottom = Math.min(room.bottom, b.bottom); }
    if (across) { room.left = Math.max(room.left, b.left); room.right = Math.min(room.right, b.right); }
  }
  return { room, cutBy, floor: Math.max(room.bottom, pane.closest('.cv-stage')?.getBoundingClientRect().bottom ?? 0) };
}

const touches = (c: DOMRect, room: Room): boolean => c.right >= room.left && c.left <= room.right && c.bottom >= room.top && c.top <= room.bottom;

/**
 * When a card is picked, the picture moves just far enough for the whole card to stand in what shows of the canvas.
 * A dock that opens under the canvas takes room from it: whenever the canvas has changed size, the picture moves up
 * until the picked card stands above the dock again. Nothing moves while the card is in full view already, and a
 * card that was moved out of sight by hand is not brought back by a change of size.
 */
export function KeepInView({ id, only, head = 5, above = 1, below = 1 }: KeepInViewProps) {
  const flow = useReactFlow();
  const store = useStoreApi();
  const rem = useRemPx();
  useEffect(() => {
    if (!id) return;
    let timer = 0;
    let frame = 0;
    let tries = 0;
    let watch: ResizeObserver | undefined;
    /** The card has just been picked, and has not been looked at since. */
    let picked = true;
    /** What showed of the canvas at the last look. */
    let before: Room | undefined;
    const look = () => {
      const pane = store.getState().domNode;
      const card = pane?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      if (!pane) return;
      // A card that was only just made is drawn a moment later.
      if (!card) { if (tries++ < 5) soon(); return; }
      const { room, floor } = shownPart(pane);
      const c = card.getBoundingClientRect();
      const v = flow.getViewport();
      const first = picked;
      // A card that has just been picked may lie under a dock that opened or grew for it: that still counts as in
      // sight, and it only has to move up. After that, in sight is what showed at the last look.
      const inSight = touches(c, first ? { ...room, bottom: floor } : before ?? room);
      picked = false;
      before = room;
      const [top, bottom] = [room.top + above * rem, room.bottom - below * rem];
      const fits = c.height <= bottom - top;
      // A box around other cards can be taller than the picture: of such a card the head is kept in view.
      const foot = fits ? c.bottom : Math.min(c.bottom, c.top + head * rem * v.zoom);
      // Up until the foot is clear, but never so far that the top leaves the picture.
      const up = Math.max(bottom - foot, Math.min(0, top - c.top));
      let dx = 0;
      let dy = up < -0.5 ? up : 0;
      if (!only) {
        const [left, right] = [room.left + rem, room.right - rem];
        if (!first) {
          // The size has changed and nothing else: only a card that was in sight is kept there.
          if (!inSight) return;
        } else if (!inSight) {
          dx = (left + right - c.left - c.right) / 2;
          dy = fits ? (top + bottom - c.top - c.bottom) / 2 : top - c.top;
        } else {
          if (!dy && c.top < top) dy = top - c.top;
          dx = c.width > right - left || c.left < left ? left - c.left : c.right > right ? right - c.right : 0;
        }
      }
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5) return;
      void flow.setViewport({ x: v.x + dx, y: v.y + dy, zoom: v.zoom }, { duration: 200 });
    };
    // The picture may be on its way somewhere: fitted again, or brought to a new card. Moving it now would stop that halfway.
    const whenStill = () => {
      const was = flow.getViewport();
      frame = window.requestAnimationFrame(() => {
        const now = flow.getViewport();
        if (now.x !== was.x || now.y !== was.y || now.zoom !== was.zoom) soon(); else look();
      });
    };
    // A dock slides open over several frames: look once the size has stopped changing.
    const soon = () => { window.clearTimeout(timer); window.cancelAnimationFrame(frame); timer = window.setTimeout(whenStill, 90); };
    // The canvas knows its own element only after it has been drawn.
    const start = window.setTimeout(() => {
      const pane = store.getState().domNode;
      if (!pane) return;
      watch = new ResizeObserver(soon);
      watch.observe(pane);
      // At its least height the canvas itself stays as it is, and only what cuts it off changes size.
      const { cutBy } = shownPart(pane);
      if (cutBy) watch.observe(cutBy);
      soon();
    }, 0);
    return () => { window.clearTimeout(start); window.clearTimeout(timer); window.cancelAnimationFrame(frame); watch?.disconnect(); };
  }, [id, only, head, above, below, rem, flow, store]);
  return null;
}
