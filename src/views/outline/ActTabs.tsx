// The row of tabs above the outline. It has the look and the keys of the shared Tabs; an act also has its number, which
// is all that is left of it when the row is too narrow for every name, even shortened. Then a list of every act, with
// its name, sits at the end of the row.

import { useEffect, useLayoutEffect } from 'react';
import type { RefObject, WheelEvent } from 'react';
import { plural } from '../../lib/util.ts';
import { arrowSelect, Button, Menu, tipProps } from '../../ui/index.ts';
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

/** A plain mouse wheel scrolls the row sideways when it does not fit, as in the row of pages above it. */
function onWheel(e: WheelEvent<HTMLDivElement>) {
  if (e.ctrlKey || e.shiftKey || e.deltaX !== 0) return;
  e.currentTarget.scrollLeft += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
}

export function ActTabs({ tabs, value, over, dragging, row, onChange }: {
  /** Keep the array stable: the row is measured again when it changes. */
  tabs: ActTab[];
  value: string;
  /** The tab that takes what is being dragged, while the pointer is on it. */
  over: string | null;
  dragging: boolean;
  row: RefObject<HTMLDivElement | null>;
  onChange: (value: string) => void;
}) {
  // Whether every name fits does not depend on the tab chosen, so changing tabs never changes the kind of row.
  // The class is set by hand because the row has to be measured without it.
  useLayoutEffect(() => {
    const el = row.current;
    if (!el) return;
    const fit = () => {
      // Full names first, then short ones, then numbers alone.
      el.classList.remove('is-snug', 'is-tight');
      if (el.scrollWidth <= el.clientWidth) return;
      el.classList.add('is-snug');
      if (el.scrollWidth > el.clientWidth) el.classList.replace('is-snug', 'is-tight');
    };
    fit();
    const watcher = new ResizeObserver(fit);
    watcher.observe(el);
    void document.fonts.ready.then(fit);
    return () => watcher.disconnect();
  }, [row, tabs]);
  useEffect(() => { row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [row, value]);

  const acts = tabs.filter((t) => t.number !== undefined);
  return (
    <div className="ol-tabbar">
    <div ref={row} className="ui-tabs ol-tabs" role="tablist" aria-label="Acts" onWheel={onWheel} onKeyDown={(e) => arrowSelect(e, tabs, value, onChange)}>
      {tabs.map((t) => {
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
      })}
    </div>
    {/* Shown by the style sheet only while the tabs are down to their numbers. */}
    <div className="ol-acts">
      <Menu placement="bottom-end" width="24rem" label="Acts"
        trigger={(props) => <Button {...props} size="sm" variant="ghost" icon="ListTree">{plural(acts.length, 'act')}</Button>}
        items={() => tabs.flatMap((t, i): MenuItem[] => {
          const pick = { checked: t.value === value, onSelect: () => onChange(t.value) };
          if (t.number === undefined) return [...(i > 0 ? ['divider' as const] : []), { ...pick, label: t.label, hint: t.count }, ...(i === 0 ? ['divider' as const] : [])];
          return [{
            ...pick,
            label: <span className="row gap-2 ol-acts-item"><span className="ol-tab-number">{t.number}</span><span className="truncate">{t.label}</span></span>,
            hint: `${plural(t.count ?? 0, 'beat')}${t.minutes !== undefined ? ` · ${formatMinutes(t.minutes)}` : ''}`,
          }];
        })} />
    </div>
    </div>
  );
}
