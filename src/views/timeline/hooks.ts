// Small behaviours the timeline needs: container size, sideways scrolling, pointer dragging.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, RefObject } from 'react';
import { remPx } from '../../lib/util.ts';

/** Size of an element in px, updated after it settles. */
export function useSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => setSize((s) => (s.w === el.clientWidth && s.h === el.clientHeight ? s : { w: el.clientWidth, h: el.clientHeight }));
    read();
    const watch = new ResizeObserver(read);
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref]);
  return size;
}

export type Watch = (id: string, el: HTMLElement) => () => void;

/**
 * How tall each card turns out, in rem. Cards report through `watch`; they are read before the browser paints
 * whenever `changed` does, and again when their contents reflow by themselves.
 */
export function useHeights(...changed: unknown[]): [ReadonlyMap<string, number>, Watch] {
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(() => new Map());
  const cards = useRef(new Map<string, HTMLElement>());
  const observer = useRef<ResizeObserver | null>(null);

  const read = useCallback(() => {
    const rem = remPx();
    setHeights((prev) => {
      let next: Map<string, number> | undefined;
      for (const [id, el] of cards.current) {
        const h = Math.round((el.offsetHeight / rem) * 100) / 100;
        if (!h || Math.abs((prev.get(id) ?? 0) - h) < 0.05) continue;
        next ??= new Map(prev);
        next.set(id, h);
      }
      return next ?? prev;
    });
  }, []);

  const watch = useCallback<Watch>((id, el) => {
    observer.current ??= new ResizeObserver(read);
    cards.current.set(id, el);
    observer.current.observe(el);
    return () => {
      if (cards.current.get(id) === el) cards.current.delete(id);
      observer.current?.unobserve(el);
    };
  }, [read]);

  useLayoutEffect(read, [read, ...changed]);
  return [heights, watch];
}

/** Let an ordinary mouse wheel move a wide area sideways when it has nothing to scroll vertically. */
export function useSideScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const on = (e: WheelEvent) => {
      if (e.ctrlKey || e.shiftKey || e.deltaX !== 0 || el.scrollHeight > el.clientHeight + 1) return;
      const before = el.scrollLeft;
      el.scrollLeft += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
      if (el.scrollLeft !== before) e.preventDefault();
    };
    el.addEventListener('wheel', on, { passive: false });
    return () => el.removeEventListener('wheel', on);
  }, [ref]);
}

export interface PointerDrag {
  /** Called on every move once the pointer has travelled far enough to count as a drag. */
  move: (x: number, y: number) => void;
  /** Dropped. Not called for a plain click. */
  drop: (x: number, y: number) => void;
  /** Always called when a drag ends, after drop. */
  end: () => void;
}

const THRESHOLD = 5;
const EDGE = 56;

/** Start following the pointer. Escape cancels; near the edge of `scroller` the area scrolls along. */
export function usePointerDrag(scroller: RefObject<HTMLElement | null>): (e: ReactPointerEvent, drag: PointerDrag) => void {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return (start, drag) => {
    if (start.button !== 0) return;
    stop.current?.();
    const from = { x: start.clientX, y: start.clientY };
    let at = from;
    let on = false;
    let frame = 0;

    const follow = () => {
      const el = scroller.current;
      if (el) {
        const r = el.getBoundingClientRect();
        const push = (p: number, lo: number, hi: number) => (p < lo + EDGE ? (p - lo - EDGE) / 5 : p > hi - EDGE ? (p - hi + EDGE) / 5 : 0);
        const [dx, dy] = [push(at.x, r.left, r.right), push(at.y, r.top, r.bottom)];
        const before = el.scrollLeft + el.scrollTop;
        el.scrollLeft += Math.max(-14, Math.min(14, dx));
        el.scrollTop += Math.max(-14, Math.min(14, dy));
        if (el.scrollLeft + el.scrollTop !== before) drag.move(at.x, at.y);
      }
      frame = requestAnimationFrame(follow);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return;
      at = { x: e.clientX, y: e.clientY };
      if (!on) {
        if (Math.hypot(at.x - from.x, at.y - from.y) < THRESHOLD) return;
        on = true;
        document.body.classList.add('tl-dragging');
        frame = requestAnimationFrame(follow);
      }
      drag.move(at.x, at.y);
    };
    const finish = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', finish);
      window.removeEventListener('keydown', onKey, true);
      cancelAnimationFrame(frame);
      document.body.classList.remove('tl-dragging');
      stop.current = null;
      if (on) drag.end();
      on = false;
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerId !== start.pointerId) return;
      if (on) {
        // The browser still sends a click after a drag; it is not meant for whatever lies underneath.
        const swallow = (c: MouseEvent) => { c.stopPropagation(); c.preventDefault(); };
        window.addEventListener('click', swallow, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', swallow, true), 0);
        drag.drop(e.clientX, e.clientY);
      }
      finish();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || !on) return;
      e.preventDefault();
      e.stopPropagation();
      finish();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', finish);
    window.addEventListener('keydown', onKey, true);
    stop.current = finish;
  };
}
