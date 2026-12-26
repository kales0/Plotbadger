import { useEffect, useRef } from 'react';
import type { KeyboardEvent, MouseEvent, WheelEvent } from 'react';
import { hrefFor, navigate, useRoute } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { cx } from '../lib/util.ts';
import { Badge } from '../ui/Chip.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Popover.tsx';
import { findView, sectionOf } from '../views/registry.tsx';
import type { ViewDef } from '../views/registry.tsx';
import { problemText, reviewText, useAlertCounts } from './sections.ts';

/** Entry count of a collection; changes to review and problems on the two tabs that deal with them. */
function TabCount({ view }: { view: ViewDef }) {
  const alerts = useAlertCounts();
  const entries = useBadger((s) => (view.collection ? s.index.byType[view.collection]?.length ?? 0 : 0));
  if (view.id === 'review') return alerts.review ? <Badge hue="butter" title={reviewText(alerts.review)}>{alerts.review}</Badge> : null;
  if (view.id === 'checks') return alerts.problems ? <Badge hue="coral" title={problemText(alerts.problems)}>{alerts.problems}</Badge> : null;
  return entries ? <span className="sect-count">{entries}</span> : null;
}

/** Arrow keys, Home and End move between the tabs; Enter or Space opens the focused one. */
function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  const all = [...e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]')];
  const at = all.indexOf(document.activeElement as HTMLElement);
  if (at < 0) return;
  if (e.key === 'ArrowRight') all[(at + 1) % all.length].focus();
  else if (e.key === 'ArrowLeft') all[(at - 1 + all.length) % all.length].focus();
  else if (e.key === 'Home') all[0].focus();
  else if (e.key === 'End') all[all.length - 1].focus();
  else if (e.key === ' ') all[at].click();
  else return;
  e.preventDefault();
}

/** A plain mouse wheel scrolls the row sideways when the tabs do not all fit. */
function onWheel(e: WheelEvent<HTMLDivElement>) {
  if (e.ctrlKey || e.shiftKey || e.deltaX !== 0) return;
  e.currentTarget.scrollLeft += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
}

/** After a mouse click the arrow keys should belong to the page again (Playthrough steps with them). */
function releaseFocus(e: MouseEvent<HTMLAnchorElement>) {
  if (e.detail > 0) e.currentTarget.blur();
}

/** The current section's pages, in a row under the top bar. */
export function SectionTabs() {
  const route = useRoute();
  const view = findView(route.view, route.arg);
  const section = sectionOf(view);
  const byType = useBadger((s) => s.index.byType);
  const row = useRef<HTMLDivElement>(null);
  const id = view?.id;
  useEffect(() => { row.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [id]);
  if (!view || !section) return null;
  return (
    <div className="sect">
      <div key={section.id} ref={row} className="sect-tabs" role="tablist" aria-label={section.label} onKeyDown={onKeyDown} onWheel={onWheel}>
        {section.tabs.map((v, i) => (
          <a
            key={v.id} role="tab" className="sect-tab" href={hrefFor(v.id)} data-hue={v.hue} aria-selected={v.id === id}
            tabIndex={v.id === id || (view.more && i === 0) ? 0 : -1} onClick={releaseFocus}
          >
            <Icon name={v.icon} className="hue-ink" />
            <span>{v.label}</span>
            <TabCount view={v} />
          </a>
        ))}
      </div>
      {section.more.length > 0 && (
        <Menu
          key={`more-${section.id}`} label={`More in ${section.label}`} placement="bottom-end" width="15rem"
          items={section.more.map((v) => ({
            label: v.label, icon: v.icon, hue: v.hue, checked: v.id === id, onSelect: () => navigate(v.id),
            hint: (v.collection && byType[v.collection]?.length) || undefined,
          }))}
          trigger={(p) => (
            <button type="button" className={cx('sect-tab sect-more', view.more && 'is-active')} {...p}>
              <span className="truncate">{view.more ? `More: ${view.label}` : 'More'}</span>
              <Icon name="ChevronDown" size="sm" />
            </button>
          )}
        />
      )}
    </div>
  );
}
