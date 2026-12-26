// Pointer-based dragging for the outline. Works across acts and nesting levels, which the shared
// useReorder (one flat list) does not. Rows describe themselves with data attributes:
//   data-drop="row"  data-beat data-act data-parent data-first (id of the first visible moment, if any)
//   data-drop="head" data-act data-first (id of the first beat; empty = drop at the end)
//   data-drop="end"  data-act
//   data-drop="loose" data-loose data-act (an entry that is in an act without a beat)
//   data-drop="nowhere" (the entries in no act)
// A beat lands between beats; a loose entry lands in an act's list, in none, or on a beat.
// The tabs above the page (data-tab) take both, see `dropOnTab`.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useEscape } from '../../lib/overlay.ts';
import { clamp, remPx } from '../../lib/util.ts';
import type { Spot } from './model.ts';
import { looseKey } from './staging.ts';
import type { Dragged, Drop } from './staging.ts';
import { dropOnTab } from './tabs.ts';

/** What a row calls itself in data-item and data-handle. */
export const itemKey = (item: Dragged): string => (item.kind === 'beat' ? item.id : looseKey(item.from, item.id));

interface Mark { top: number; left: number; width: number; height: number; into: boolean }
/** Marked by a line or a box on the page, or by the tab itself. */
interface Target { drop: Drop; mark?: Mark; tab?: string }
interface Session { item: Dragged; x0: number; y0: number; x: number; y: number; live: boolean; target: Target | null; stop: () => void }

const START_PX = 5;

/** For a loose entry: a row of an act's list, a beat that takes it, or else the end of the act the pointer is in. */
function looseTarget(el: HTMLElement, rect: DOMRect, y: number, item: Dragged & { kind: 'loose' }, canAttach: (id: string, beat: string) => boolean, line: (y: number) => Mark, box: (rect: DOMRect) => Mark): Target | null {
  const { drop, beat } = el.dataset;
  const act = el.dataset.act || null;
  const edge = 0.125 * remPx();
  if (drop === 'nowhere') return item.from === null ? null : { drop: { kind: 'loose', to: { act: null } }, mark: box((el.querySelector('.ui-section-head') ?? el).getBoundingClientRect()) };
  if (drop === 'row' && beat && canAttach(item.id, beat)) return { drop: { kind: 'attach', beat }, mark: box(rect) };
  if (act === null) return null;
  if (drop === 'loose') {
    const top = y < rect.top + rect.height / 2;
    return { drop: { kind: 'loose', to: { act, [top ? 'before' : 'after']: el.dataset.loose } }, mark: line(top ? rect.top - edge : rect.bottom + edge) };
  }
  const rows = [...el.closest('.ol-act')?.querySelectorAll<HTMLElement>('[data-drop="loose"]') ?? []].filter((x) => x.dataset.loose !== item.id);
  if (drop === 'end' && rows.length) return { drop: { kind: 'loose', to: { act, before: rows[0].dataset.loose } }, mark: line(rows[0].getBoundingClientRect().top - edge) };
  if (item.from === act) return null;
  const last = rows[rows.length - 1] ?? el.closest('.ol-act')?.querySelector('[data-drop="end"]') ?? el;
  return { drop: { kind: 'loose', to: { act } }, mark: line(last.getBoundingClientRect().bottom + edge) };
}

function findTarget(doc: HTMLElement, s: Session, canAttach: (id: string, beat: string) => boolean): Target | null {
  const { item } = s;
  const rem = remPx();
  const origin = doc.getBoundingClientRect();
  const moving = doc.querySelector(`[data-item="${CSS.escape(itemKey(item))}"]`);
  let best: { el: HTMLElement; rect: DOMRect; gap: number } | undefined;
  for (const el of doc.querySelectorAll<HTMLElement>('[data-drop]')) {
    if (moving?.contains(el)) continue;
    if (item.kind === 'beat' ? el.dataset.drop === 'loose' || el.dataset.drop === 'nowhere' : el.dataset.loose === item.id) continue;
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
  const box = (r: DOMRect): Mark => ({ top: r.top - origin.top, left: r.left - origin.left, width: r.width, height: r.height, into: true });
  const edge = 0.25 * rem;
  if (item.kind === 'loose') return looseTarget(el, rect, s.y, item, canAttach, line, box);

  const at = (spot: Spot, mark: Mark): Target => ({ drop: { kind: 'beat', spot }, mark });
  if (drop === 'end') return at({ act, parent: null }, line(rect.top - edge));
  if (drop === 'head') return at({ act, parent: null, before: first || undefined }, line(rect.bottom + edge));
  // Pulling the beat to the right while over another one puts it inside.
  if (gap === 0 && s.x - s.x0 > 2.5 * rem) return at({ act, parent: beat }, box(rect));
  if (s.y < rect.top + rect.height / 2) return at({ act, parent, before: beat }, line(rect.top - edge));
  if (first) return at({ act, parent: beat, before: first }, line(rect.bottom + edge, 3 * rem));
  return at({ act, parent, after: beat }, line(rect.bottom + edge));
}

const inside = (r: DOMRect, x: number, y: number, pad = 0): boolean => x >= r.left - pad && x <= r.right + pad && y >= r.top && y <= r.bottom;

function tabTarget(tabs: HTMLElement, s: Session): Target | null {
  // As wide as the box that marks it.
  const el = [...tabs.querySelectorAll<HTMLElement>('[data-tab]')].find((x) => inside(x.getBoundingClientRect(), s.x, s.y, 0.375 * remPx()));
  const tab = el?.dataset.tab;
  const drop = tab ? dropOnTab(s.item, tab) : null;
  return drop && { drop, tab };
}

const sameTarget = (a: Target | null, b: Target | null): boolean => a === b || (!!a && !!b && JSON.stringify(a) === JSON.stringify(b));

export interface BeatDrag {
  /** What is being dragged, once it has really moved. */
  dragging: Dragged | null;
  /** The tab it would go to if it were let go now. */
  tab: string | null;
  begin: (item: Dragged, e: ReactPointerEvent<HTMLElement>) => void;
  /** Drop line, drop box and the label that follows the pointer. Render inside the document element. */
  layer: ReactNode;
}

export function useBeatDrag({ scroller, doc, tabs, nameOf, placeOf, canAttach, onDrop }: {
  scroller: RefObject<HTMLElement | null>;
  /** Positioned element that contains every row. */
  doc: RefObject<HTMLElement | null>;
  /** The row of tabs. */
  tabs: RefObject<HTMLElement | null>;
  nameOf: (id: string) => string;
  /** Says in words what dropping here does. */
  placeOf: (item: Dragged, drop: Drop) => string;
  canAttach: (id: string, beat: string) => boolean;
  onDrop: (item: Dragged, drop: Drop) => void;
}): BeatDrag {
  const [dragging, setDragging] = useState<Dragged | null>(null);
  const [target, setTarget] = useState<Target | null>(null);
  const session = useRef<Session | null>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const latest = useRef({ onDrop, canAttach });
  latest.current = { onDrop, canAttach };

  const finish = useCallback((commit: boolean) => {
    const s = session.current;
    if (!s) return;
    session.current = null;
    s.stop();
    setDragging(null);
    setTarget(null);
    if (commit && s.live && s.target) latest.current.onDrop(s.item, s.target.drop);
  }, []);

  useEffect(() => () => finish(false), [finish]);
  useEscape(dragging !== null, () => finish(false));

  const begin = useCallback((item: Dragged, e: ReactPointerEvent<HTMLElement>) => {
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
      // Near an edge the page scrolls. Over the tabs it stays where it is, and the row scrolls sideways instead.
      const bar = tabs.current?.getBoundingClientRect();
      const over = bar && inside(bar, s.x, s.y) ? tabs.current : null;
      const r = over && bar ? bar : box.getBoundingClientRect();
      const [at, start, end] = over ? [s.x, r.left, r.right] : [s.y, r.top, r.bottom];
      const zone = 4 * remPx();
      const pull = at < start + zone ? at - (start + zone) : at > end - zone ? at - (end - zone) : 0;
      if (pull) (over ?? box)[over ? 'scrollLeft' : 'scrollTop'] += clamp(pull / 5, -18, 18);
      if (ghost.current) ghost.current.style.transform = `translate(${s.x + 14}px, ${s.y + 12}px)`;
      const next = over ? tabTarget(over, s) : findTarget(doc.current, s, latest.current.canAttach);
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
        setDragging(item);
      }
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    session.current = {
      item, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, live: false, target: null,
      stop: () => {
        cancelAnimationFrame(frame);
        document.body.classList.remove('ol-grabbing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onCancel);
      },
    };
    frame = requestAnimationFrame(tick);
  }, [doc, finish, scroller, tabs]);

  const mark = target?.mark;
  const layer = dragging === null ? null : (
    <>
      {mark && <div className={mark.into ? 'ol-dropbox' : 'ol-dropline'} style={{ top: mark.top, left: mark.left, width: mark.width, height: mark.into ? mark.height : undefined }} />}
      {createPortal(
        <div ref={ghost} className="ol-ghost">
          <span className="strong truncate">{nameOf(dragging.id)}</span>
          {target && <span className="meta truncate">{placeOf(dragging, target.drop)}</span>}
        </div>,
        document.body,
      )}
    </>
  );
  return { dragging, tab: target?.tab ?? null, begin, layer };
}
