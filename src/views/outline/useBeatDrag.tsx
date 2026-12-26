// Pointer-based dragging for the outline. Works across acts and nesting levels, which the shared
// useReorder (one flat list) does not. Rows describe themselves with data attributes:
//   data-drop="row"  data-beat data-act data-parent data-first (id of the first visible moment, if any)
//   data-drop="head" data-act data-first (id of the first beat; empty = drop at the end)
//   data-drop="end"  data-act

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useEscape } from '../../lib/overlay.ts';
import { clamp, remPx } from '../../lib/util.ts';
import type { Spot } from './model.ts';

interface Mark { top: number; left: number; width: number; height: number; into: boolean }
interface Target { spot: Spot; mark: Mark }
interface Session { id: string; x0: number; y0: number; x: number; y: number; live: boolean; target: Target | null; stop: () => void }

const START_PX = 5;

function findTarget(doc: HTMLElement, s: Session): Target | null {
  const rem = remPx();
  const origin = doc.getBoundingClientRect();
  const moving = doc.querySelector(`[data-item="${CSS.escape(s.id)}"]`);
  let best: { el: HTMLElement; rect: DOMRect; gap: number } | undefined;
  for (const el of doc.querySelectorAll<HTMLElement>('[data-drop]')) {
    if (moving?.contains(el)) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.height) continue;
    const gap = s.y < rect.top ? rect.top - s.y : s.y > rect.bottom ? s.y - rect.bottom : 0;
    if (!best || gap < best.gap) best = { el, rect, gap };
  }
  if (!best) return null;
  const { el, rect, gap } = best;
  const { drop, beat = '', first } = el.dataset;
  const act = el.dataset.act || null;
  const parent = el.dataset.parent || null;
  const line = (y: number, indent = 0): Mark => ({ top: y - origin.top, left: rect.left - origin.left + indent, width: rect.width - indent, height: 0, into: false });
  const edge = 0.25 * rem;

  if (drop === 'end') return { spot: { act, parent: null }, mark: line(rect.top - edge) };
  if (drop === 'head') return { spot: { act, parent: null, before: first || undefined }, mark: line(rect.bottom + edge) };
  // Pulling the beat to the right while over another one puts it inside.
  if (gap === 0 && s.x - s.x0 > 2.5 * rem) {
    return { spot: { act, parent: beat }, mark: { top: rect.top - origin.top, left: rect.left - origin.left, width: rect.width, height: rect.height, into: true } };
  }
  if (s.y < rect.top + rect.height / 2) return { spot: { act, parent, before: beat }, mark: line(rect.top - edge) };
  if (first) return { spot: { act, parent: beat, before: first }, mark: line(rect.bottom + edge, 3 * rem) };
  return { spot: { act, parent, after: beat }, mark: line(rect.bottom + edge) };
}

const sameTarget = (a: Target | null, b: Target | null): boolean => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export interface BeatDrag {
  /** Id of the beat being dragged, once it has really moved. */
  dragging: string | null;
  begin: (id: string, e: ReactPointerEvent<HTMLElement>) => void;
  /** Drop line, drop box and the label that follows the pointer. Render inside the document element. */
  layer: ReactNode;
}

export function useBeatDrag({ scroller, doc, nameOf, placeOf, onDrop }: {
  scroller: RefObject<HTMLElement | null>;
  /** Positioned element that contains every row. */
  doc: RefObject<HTMLElement | null>;
  nameOf: (id: string) => string;
  /** Says in words where a spot is. */
  placeOf: (spot: Spot) => string;
  onDrop: (id: string, spot: Spot) => void;
}): BeatDrag {
  const [dragging, setDragging] = useState<string | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const session = useRef<Session | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  const finish = useCallback((commit: boolean) => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    s.stop();
    setDragging(null);
    setTarget(null);
    if (commit && s.live && s.target) drop.current(s.id, s.target.spot);
  }, []);

  useEffect(() => () => finish(false), [finish]);
  useEscape(dragging !== null, () => finish(false));

  const begin = useCallback((id: string, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();               // no text selection…
    e.currentTarget.focus();          // …but keep the handle focused for the arrow keys
    finish(false);
    let frame = 0;

    const tick = () => {
      const s = session.current;
      const box = scroller.current;
      if (!s || !box || !doc.current) return;
      frame = requestAnimationFrame(tick);
      if (!s.live) return;
      const r = box.getBoundingClientRect();
      const zone = 4 * remPx();
      const pull = s.y < r.top + zone ? s.y - (r.top + zone) : s.y > r.bottom - zone ? s.y - (r.bottom - zone) : 0;
      if (pull) box.scrollTop += clamp(pull / 5, -18, 18);
      if (ghost.current) ghost.current.style.transform = `translate(${s.x + 14}px, ${s.y + 12}px)`;
      const next = findTarget(doc.current, s);
      if (!sameTarget(next, s.target)) { s.target = next; setTarget(next); }
    };
    const onMove = (ev: PointerEvent) => {
      const s = session.current;
      if (!s) return;
      s.x = ev.clientX;
      s.y = ev.clientY;
      if (!s.live && Math.hypot(s.x - s.x0, s.y - s.y0) > START_PX) {
        s.live = true;
        document.body.classList.add('ol-grabbing');
        setDragging(id);
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    session.current = {
      id, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, live: false, target: null,
      stop: () => {
        cancelAnimationFrame(frame);
        document.body.classList.remove('ol-grabbing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      },
    };
    frame = requestAnimationFrame(tick);
  }, [doc, finish, scroller]);

  const mark = target?.mark;
  const layer = dragging === null ? null : (
    <>
      {mark && <div className={mark.into ? 'ol-dropbox' : 'ol-dropline'} style={{ top: mark.top, left: mark.left, width: mark.width, height: mark.into ? mark.height : undefined }} />}
      {createPortal(
        <div ref={ghost} className="ol-ghost">
          <span className="strong truncate">{nameOf(dragging)}</span>
          {target && <span className="meta truncate">{placeOf(target.spot)}</span>}
        </div>,
        document.body,
      )}
    </>
  );
  return { dragging, begin, layer };
}
