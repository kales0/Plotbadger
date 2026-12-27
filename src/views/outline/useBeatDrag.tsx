// Pointer-based dragging for the story page. Works across acts and nesting levels, which the shared
// useReorder (one flat list) does not. Cards and rows describe themselves with data attributes:
//   data-drop="row"  data-beat data-act data-parent data-first (id of the first visible moment, if any)
//   data-drop="head" data-act data-first (id of the first beat; empty = drop at the end)
//   data-drop="end"  data-act (the card that ends an act's beats)
//   data-card="1" on the cards of an act, which stand side by side: a beat lands before, after or inside one
//   data-drop="loose" data-loose data-act (an entry that is in an act without a beat)
//   data-drop="tray" data-act (the part of an act's tray for what is in the act without a beat)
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

/** `upright`: a bar beside a card, as tall as the card. Otherwise a line across, or with `into` a box around. */
interface Mark { top: number; left: number; width: number; height: number; into: boolean; upright?: boolean }
/** Marked by a line, a bar or a box on the page, or by the tab itself. */
interface Target { drop: Drop; mark?: Mark; tab?: string }
interface Session { item: Dragged; x0: number; y0: number; x: number; y: number; live: boolean; target: Target | null; stop: () => void }

const START_PX = 5;

/** For a loose entry: a row of an act's list, a beat that takes it, or else the end of the act the pointer is in. `near`: the pointer is on what was found, or close by. */
function looseTarget(el: HTMLElement, rect: DOMRect, y: number, near: boolean, item: Dragged & { kind: 'loose' }, canAttach: (id: string, beat: string) => boolean, line: (y: number, indent?: number, within?: DOMRect) => Mark, box: (rect: DOMRect) => Mark): Target | null {
  const { drop, beat } = el.dataset;
  const act = el.dataset.act || null;
  const edge = 0.125 * remPx();
  if (drop === 'nowhere') return item.from === null ? null : { drop: { kind: 'loose', to: { act: null } }, mark: box((el.querySelector('.ui-section-head') ?? el).getBoundingClientRect()) };
  // Between two cards, or past the last one of a row, it is the act that is meant, not the nearest beat.
  if (drop === 'row' && beat && near && canAttach(item.id, beat)) return { drop: { kind: 'attach', beat }, mark: box(rect) };
  if (act === null) return null;
  if (drop === 'loose') {
    const top = y < rect.top + rect.height / 2;
    return { drop: { kind: 'loose', to: { act, [top ? 'before' : 'after']: el.dataset.loose } }, mark: line(top ? rect.top - edge : rect.bottom + edge) };
  }
  // Anywhere else in the act puts it in the act's tray. The mark is drawn there, which may be beside the beats.
  const rows = [...el.closest('.ol-act')?.querySelectorAll<HTMLElement>('[data-drop="loose"]') ?? []].filter((x) => x.dataset.loose !== item.id);
  if (drop === 'end' && rows.length) { const r = rows[0].getBoundingClientRect(); return { drop: { kind: 'loose', to: { act, before: rows[0].dataset.loose } }, mark: line(r.top - edge, 0, r) }; }
  if (item.from === act) return null;
  const to: Drop = { kind: 'loose', to: { act } };
  if (rows.length) { const r = rows[rows.length - 1].getBoundingClientRect(); return { drop: to, mark: line(r.bottom + edge, 0, r) }; }
  const tray = drop === 'tray' ? el : el.closest('.ol-act')?.querySelector<HTMLElement>('[data-drop="tray"]');
  if (tray?.getBoundingClientRect().height) return { drop: to, mark: box(tray.getBoundingClientRect()) };
  const last = el.closest('.ol-act')?.querySelector('[data-drop="end"]') ?? el;
  return { drop: to, mark: line(last.getBoundingClientRect().bottom + edge) };
}

/** A tray that stands to the right of its act's beats, not below them. */
function besideBeats(tray: HTMLElement | null | undefined): boolean {
  const track = tray?.parentElement?.querySelector(':scope > .ol-track');
  return !!tray && !!track && tray.getBoundingClientRect().left >= track.getBoundingClientRect().right;
}

/** The tray the pointer is over or level with, in the column of the trays. */
function trayUnder(doc: HTMLElement, s: Session): HTMLElement | null {
  for (const act of doc.querySelectorAll<HTMLElement>('.ol-act')) {
    const r = act.getBoundingClientRect();
    if (s.y < r.top || s.y > r.bottom) continue;
    const tray = act.querySelector<HTMLElement>(':scope > .ol-tray');
    return tray && besideBeats(tray) && s.x >= tray.getBoundingClientRect().left - 0.75 * remPx() ? tray : null;
  }
  return null;
}

/** How far the pointer is from a box, in both directions. 0 = on it. */
const distance = (r: DOMRect, x: number, y: number): number => Math.hypot(x < r.left ? r.left - x : x > r.right ? x - r.right : 0, y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0);

/** The cards of an act the pointer is among. There only they are targets, not the act's heading above them. */
function flowUnder(doc: HTMLElement, s: Session): HTMLElement | null {
  for (const flow of doc.querySelectorAll<HTMLElement>('.ol-flow')) if (inside(flow.getBoundingClientRect(), s.x, s.y)) return flow;
  return null;
}

/** Whether the card next to this one, on the given side, stands in the same row. */
function hasNeighbour(card: HTMLElement, rect: DOMRect, side: 'left' | 'right'): boolean {
  const other = side === 'left' ? card.previousElementSibling : card.nextElementSibling;
  if (!(other instanceof HTMLElement) || !other.classList.contains('ol-card')) return false;
  const r = other.getBoundingClientRect();
  return Math.abs(r.top - rect.top) < 2 && (side === 'left' ? r.right <= rect.left : r.left >= rect.right);
}

function findTarget(doc: HTMLElement, s: Session, canAttach: (id: string, beat: string) => boolean): Target | null {
  const { item } = s;
  const rem = remPx();
  const origin = doc.getBoundingClientRect();
  const moving = doc.querySelector<HTMLElement>(`[data-item="${CSS.escape(itemKey(item))}"]`);
  // Where a tray stands beside the beats, the pointer is over one or the other, and only that side is a target.
  const tray = item.kind === 'loose' ? trayUnder(doc, s) : null;
  const flow = tray ? null : flowUnder(doc, s);
  let best: { el: HTMLElement; rect: DOMRect; gap: number } | undefined;
  for (const el of doc.querySelectorAll<HTMLElement>('[data-drop]')) {
    if (moving?.contains(el)) continue;
    if (item.kind === 'beat' ? el.dataset.drop === 'loose' || el.dataset.drop === 'nowhere' || el.dataset.drop === 'tray' : el.dataset.loose === item.id) continue;
    if (tray ? !tray.contains(el) : besideBeats(el.closest<HTMLElement>('.ol-tray'))) continue;
    if (flow && !flow.contains(el)) continue;
    const rect = el.getBoundingClientRect();
    if (!rect.height) continue;
    // Cards stand side by side, so what is nearest is measured across as well as down.
    const gap = distance(rect, s.x, s.y);
    // Of two that are as near, the one inside the other is what is meant.
    if (!best || gap < best.gap || (gap === best.gap && best.el.contains(el))) best = { el, rect, gap };
  }
  if (!best) return null;
  const { el, rect, gap } = best;
  const { drop, beat = '', first } = el.dataset;
  const act = el.dataset.act || null;
  const parent = el.dataset.parent || null;
  const line = (y: number, indent = 0, within = rect): Mark => ({ top: y - origin.top, left: within.left - origin.left + indent, width: within.width - indent, height: 0, into: false });
  const box = (r: DOMRect): Mark => ({ top: r.top - origin.top, left: r.left - origin.left, width: r.width, height: r.height, into: true });
  /** Beside a card: half way to its neighbour in the row, so that "after this one" and "before the next" are marked in the same place. */
  const bar = (card: HTMLElement, r: DOMRect, side: 'left' | 'right'): Mark => {
    const between = card.parentElement && hasNeighbour(card, r, side) ? parseFloat(getComputedStyle(card.parentElement).columnGap) / 2 : 0;
    const off = between || 0.5 * rem;
    return { top: r.top - origin.top, left: (side === 'left' ? r.left - off : r.right + off) - origin.left, width: 0, height: r.height, into: false, upright: true };
  };
  const edge = 0.25 * rem;
  if (item.kind === 'loose') return looseTarget(el, rect, s.y, gap <= 1.5 * rem, item, canAttach, line, box);

  const at = (spot: Spot, mark: Mark): Target => ({ drop: { kind: 'beat', spot }, mark });
  if (drop === 'end') {
    // The card that ends the act: after the last beat, or the first beat of an act that has none.
    return at({ act, parent: null }, el.previousElementSibling?.classList.contains('ol-card') ? bar(el, rect, 'left') : box(rect));
  }
  if (drop === 'head') {
    const card = first ? doc.querySelector<HTMLElement>(`.ol-card[data-beat="${CSS.escape(first)}"]`) : null;
    return at({ act, parent: null, before: first || undefined }, card ? bar(card, card.getBoundingClientRect(), 'left') : line(rect.bottom + edge));
  }
  if (el.dataset.card) {
    // Its left third: before it. Its right third: after it. Its middle: inside it, as its last moment.
    const third = rect.width / 3;
    if (gap === 0 && s.x > rect.left + third && s.x < rect.right - third) return at({ act, parent: beat }, box(rect));
    const before = gap === 0 ? s.x <= rect.left + third : s.x < rect.left + rect.width / 2;
    return before ? at({ act, parent: null, before: beat }, bar(el, rect, 'left')) : at({ act, parent: null, after: beat }, bar(el, rect, 'right'));
  }
  // A moment in the list of a card. Pulling a moment of the same card to the right while over another puts it inside.
  const card = el.closest('.ol-card');
  if (gap === 0 && s.x - s.x0 > 2.5 * rem && !!card && moving?.closest('.ol-card') === card) return at({ act, parent: beat }, box(rect));
  if (s.y < rect.top + rect.height / 2) return at({ act, parent, before: beat }, line(rect.top - edge));
  if (first) return at({ act, parent: beat, before: first }, line(rect.bottom + edge, 3 * rem));
  return at({ act, parent, after: beat }, line(rect.bottom + edge));
}

const inside = (r: DOMRect, x: number, y: number, pad = 0): boolean => x >= r.left - pad && x <= r.right + pad && y >= r.top && y <= r.bottom;

function tabTarget(tabs: HTMLElement, s: Session): Target | null {
  const el = [...tabs.querySelectorAll<HTMLElement>('[data-tab]')].find((x) => {
    // An act that has scrolled out of sight is not under the pointer, even where its tab would be.
    const strip = x.closest<HTMLElement>('.ol-tabs');
    // As wide as the box that marks it.
    return inside(x.getBoundingClientRect(), s.x, s.y, 0.375 * remPx()) && (!strip || inside(strip.getBoundingClientRect(), s.x, s.y));
  });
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
  /** Drop line, bar or box and the label that follows the pointer. Render inside the document element. */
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
      // Near an edge the page scrolls. Over the tabs it stays where it is, and the acts in the row scroll sideways instead.
      const bar = tabs.current?.getBoundingClientRect();
      const over = bar && inside(bar, s.x, s.y) ? tabs.current : null;
      // "All" and "Unassigned" stand still at the two ends of the row: only the acts between them scroll.
      const strip = over?.querySelector<HTMLElement>('.ol-tabs') ?? over;
      const r = (strip ?? box).getBoundingClientRect();
      const [at, start, end] = strip ? [s.x, r.left, r.right] : [s.y, r.top, r.bottom];
      const zone = Math.min(4 * remPx(), (end - start) / 4);
      const pull = at < start + zone ? at - (start + zone) : at > end - zone ? at - (end - zone) : 0;
      // Not while the pointer is on one of the two tabs at the ends.
      if (pull && (!strip || inside(r, s.x, s.y))) (strip ?? box)[strip ? 'scrollLeft' : 'scrollTop'] += clamp(pull / 5, -18, 18);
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
      {mark && (mark.upright
        ? <div className="ol-dropline is-upright" style={{ top: mark.top, left: mark.left, height: mark.height }} />
        : <div className={mark.into ? 'ol-dropbox' : 'ol-dropline'} style={{ top: mark.top, left: mark.left, width: mark.width, height: mark.into ? mark.height : undefined }} />)}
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
