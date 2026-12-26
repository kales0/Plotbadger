// Small pieces shared by the layouts of a list page.

import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { CollectionDef } from '../../../shared/schema.ts';
import { EntitySheet } from '../../entity/index.ts';
import { createEntity } from '../../lib/store.ts';
import { cx } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import { countOf } from './query.ts';
import type { RowInfo } from './rowInfo.ts';

/** Text with the searched words marked. */
export function Marked({ text, words }: { text: string; words: string[] }) {
  if (!words.length || !text) return <>{text}</>;
  const pattern = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length).join('|')})`, 'gi');
  // With one capture group, split() puts the matches at the odd positions.
  return <>{text.split(pattern).map((part, i) => (i % 2 ? <mark key={i} className="lst-hit">{part}</mark> : part))}</>;
}

/** Selection box. A button rather than an input so that shift-click can be read. */
export function Check({ checked, name, onToggle }: { checked: boolean; name: string; onToggle: (shift: boolean) => void }) {
  return (
    <button
      type="button" role="checkbox" aria-checked={checked} aria-label={`Select ${name}`} className="lst-check"
      onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
      onClick={(e) => { e.stopPropagation(); onToggle(e.shiftKey); }}
    ><span className="lst-checkbox">{checked && <Icon name="Check" size="sm" />}</span></button>
  );
}

const MAX_PILLS = 6;

/** What an entry is connected to, counted in words. `onPick` opens the list behind one (null = all of them). */
export function LinkPills({ id, info, onPick }: { id: string; info: RowInfo; onPick: (anchor: HTMLElement, id: string, type: CollectionKey | null) => void }) {
  if (!info.links.length) return null;
  const shown = info.links.length > MAX_PILLS ? info.links.slice(0, MAX_PILLS - 1) : info.links;
  return (
    <span className="lst-pills">
      {shown.map(({ type, count }) => {
        const def = COLLECTION_BY_KEY[type];
        return (
          <button key={type} type="button" className="lst-pill" data-hue={def.hue} aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); onPick(e.currentTarget, id, type); }}>
            <Icon name={def.icon} size="sm" />{countOf(def, count)}
          </button>
        );
      })}
      {shown.length < info.links.length && (
        <button type="button" className="lst-pill" data-hue="slate" aria-haspopup="dialog" onClick={(e) => { e.stopPropagation(); onPick(e.currentTarget, id, null); }}>
          {info.links.slice(shown.length).reduce((n, x) => n + x.count, 0)} more
        </button>
      )}
    </span>
  );
}

/** The full content of an entry, put on the page only when it is near the visible part of it. */
export function LazySheet({ id, omit }: { id: string; omit: string }) {
  const [near, setNear] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const keys = useMemo(() => omit.split('|').filter(Boolean), [omit]);
  useLayoutEffect(() => {
    const el = box.current;
    if (near || !el) return;
    const { top, bottom } = el.getBoundingClientRect();
    if (top < window.innerHeight + 400 && bottom > -400) { setNear(true); return; }
    const watcher = new IntersectionObserver((seen) => { if (seen.some((x) => x.isIntersecting)) setNear(true); }, { rootMargin: '400px' });
    watcher.observe(el);
    return () => watcher.disconnect();
  }, [near]);
  return near ? <EntitySheet id={id} dense omit={keys} /> : <div ref={box} className="lst-pending" />;
}

/** "+ New …" at the end of a list: turns into a name box; Enter adds and stays ready for the next one. */
export function QuickAdd({ def, preset, onAdded, depth, start, onClose }: {
  def: CollectionDef; preset: Partial<Entity>; onAdded: (e: Entity) => void; depth?: number; start?: boolean; onClose?: () => void;
}) {
  const [open, setOpen] = useState(!!start);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const label = `New ${def.singular.toLowerCase()}`;
  const close = () => { setOpen(false); setName(''); onClose?.(); };
  const add = async () => {
    const text = name.trim();
    if (!text || busy) return;
    setBusy(true);
    try {
      const made = await createEntity(def.key, { ...preset, name: text });
      setName('');
      onAdded(made);
    } catch { /* the store has shown the error; the name stays in the box */ } finally { setBusy(false); }
  };
  return (
    <div className={cx('lst-add', open && 'is-open')} style={depth ? { paddingLeft: `${2.25 + depth * 1.5}rem` } : undefined}>
      <Icon name="Plus" size="sm" />
      {open ? (
        <input
          autoFocus type="text" autoComplete="off" className="ui-input" aria-label={`Name of the ${label.toLowerCase()}`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)}
          onBlur={() => { if (!name.trim() && !busy) close(); }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void add(); }
            else if (e.key === 'Escape') { e.preventDefault(); close(); }
          }}
        />
      ) : <button type="button" onClick={() => setOpen(true)}>{label}</button>}
    </div>
  );
}
