// The row of tabs above the outline. It has the look and the keys of the shared Tabs; an act also has its number, which
// is all that is left of it when the row is too narrow for every name, even shortened. Then a list of every act, with
// its name, sits at the end of the row. "All" and "Unassigned" stand at the two ends of the row and stay there: only
// the acts between them scroll.

import { useEffect, useLayoutEffect, useRef } from 'react';
import type { KeyboardEvent, RefObject, WheelEvent } from 'react';
import { plural } from '../../lib/util.ts';
import { Button, Menu, tipProps } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { formatMinutes } from './model.ts';

export interface ActTab {
  value: string;
  label: string;
  /** Only acts have one: their place in the story. */
  number?: number;
  count?: number;
  /** Play time of an act, where any of its beats has an estimate. */
  minutes?: number;
}

/**
 * Tells the style sheet which edges of a strip that scrolls sideways have more beyond them, so that it fades there
 * and what is cut off reads as "more this way". `key`: changes when what is in the strip does.
 */
export function useMoreEdges(strip: RefObject<HTMLElement | null>, key: unknown): void {
  useLayoutEffect(() => {
    const el = strip.current;
    if (!el) return;
    const mark = () => {
      el.classList.toggle('is-more-start', el.scrollLeft > 1);
      el.classList.toggle('is-more-end', el.scrollLeft + el.clientWidth < el.scrollWidth - 1);
    };
    mark();
    el.addEventListener('scroll', mark, { passive: true });
    // Its own width, and that of what is in it: names are shortened and hidden to make them fit.
    const watcher = new ResizeObserver(mark);
    watcher.observe(el);
    for (const child of el.children) watcher.observe(child);
    return () => { el.removeEventListener('scroll', mark); watcher.disconnect(); };
  }, [strip, key]);
}

export function ActTabs({ tabs, value, over, dragging, row, onChange }: {
  /** Keep the array stable: the row is measured again when it changes. */
  tabs: ActTab[];
  value: string;
  /** The tab that takes what is being dragged, while the pointer is on it. */
  over: string | null;
  dragging: boolean;
  /** The whole row, with every tab in it. Dragging looks here for the tab under the pointer. */
  row: RefObject<HTMLDivElement | null>;
  onChange: (value: string) => void;
}) {
  /** The acts: the part of the row that scrolls. */
  const strip = useRef<HTMLDivElement>(null);
  // Whether every name fits does not depend on the tab chosen, so changing tabs never changes the kind of row.
  // The class is set by hand because the row has to be measured without it.
  useLayoutEffect(() => {
    const el = row.current;
    const acts = strip.current;
    if (!el || !acts) return;
    // The acts get the room the two tabs at the ends leave. A pixel of slack, because the two widths are rounded apart.
    const fits = () => acts.scrollWidth - acts.clientWidth <= 1;
    const fit = () => {
      // Full names first, then short ones, then numbers alone.
      el.classList.remove('is-snug', 'is-tight');
      if (fits()) return;
      el.classList.add('is-snug');
      if (!fits()) el.classList.replace('is-snug', 'is-tight');
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    void document.fonts.ready.then(fit);
    return () => watcher.disconnect();
  }, [row, tabs]);
  useMoreEdges(strip, tabs);
  useEffect(() => { row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [row, value]);

  /** A plain mouse wheel scrolls the acts sideways when they do not fit, as in the row of pages above it. */
  const onWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (e.ctrlKey || e.shiftKey || e.deltaX !== 0 || !strip.current) return;
    strip.current.scrollLeft += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  };
  /** Left and right go from tab to tab through the whole row and round again, as in the shared Tabs. */
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step || !tabs.length) return;
    e.preventDefault();
    const next = tabs[(tabs.findIndex((t) => t.value === value) + step + tabs.length) % tabs.length].value;
    onChange(next);
    e.currentTarget.querySelector<HTMLElement>(`[data-tab="${CSS.escape(next)}"]`)?.focus();
  };

  // What comes before the first act and after the last one stays where it is.
  const acts: ActTab[] = [];
  const before: ActTab[] = [];
  const after: ActTab[] = [];
  for (const t of tabs) (t.number !== undefined ? acts : acts.length ? after : before).push(t);
  const button = (t: ActTab) => {
    const act = t.number !== undefined;
    return (
      <button key={t.value} type="button" role="tab" data-tab={t.value} aria-selected={t.value === value} tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)}
        aria-label={act ? `${t.number}. ${t.label}, ${plural(t.count ?? 0, 'beat')}` : undefined} {...(act && !dragging ? tipProps(t.label) : {})}>
        {act && <span className="ol-tab-number">{t.number}</span>}
        <span className={act ? 'truncate ol-tab-name' : undefined}>{t.label}</span>
        {t.count !== undefined && <span className={act ? 'meta ol-tab-count' : 'meta'}>{t.count}</span>}
        {over === t.value && <span className="ol-dropbox" />}
      </button>
    );
  };
  return (
    <div className="ol-tabbar">
    <div ref={row} className="ui-tabs ol-tabrow" role="tablist" aria-label="Acts" onWheel={onWheel} onKeyDown={onKeyDown}>
      {before.map(button)}
      <div ref={strip} className="ol-tabs" role="presentation">{acts.map(button)}</div>
      {after.map(button)}
    </div>
    {/* Shown by the style sheet only while the tabs are down to their numbers. */}
    <div className="ol-acts">
      <Menu placement="bottom-end" width="30rem" label="Acts"
        trigger={(props) => <Button {...props} size="sm" variant="ghost" icon="ListTree">{plural(acts.length, 'act')}</Button>}
        items={() => tabs.flatMap((t, i): MenuItem[] => {
          const pick = { checked: t.value === value, onSelect: () => onChange(t.value) };
          if (t.number === undefined) return [...(i > 0 ? ['divider' as const] : []), { ...pick, label: t.label, hint: t.count }, ...(i === 0 ? ['divider' as const] : [])];
          return [{
            ...pick,
            label: <span className="row gap-2 ol-acts-item"><span className="ol-tab-number">{t.number}</span><span className="ol-acts-name">{t.label}</span></span>,
            hint: `${plural(t.count ?? 0, 'beat')}${t.minutes !== undefined ? ` · ${formatMinutes(t.minutes)}` : ''}`,
          }];
        })} />
    </div>
    </div>
  );
}
