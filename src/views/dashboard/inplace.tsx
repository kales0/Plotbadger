// Reading and editing entries where they are listed: a row that slides open into the whole entry.
// Shared by the dashboard and the checks report.

import { memo, useCallback, useMemo } from 'react';
import type { ReactNode } from 'react';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { coverOf, EntityActions, EntitySheet, EntityTile, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';
import { getPref, usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Icon, IconButton, IconTile } from '../../ui/index.ts';
import './inplace.css';

const NONE: string[] = [];
/** On the line itself while a row is open. */
const ON_LINE = ['name', 'status'];

/** Which things are open under one remembered key. */
export function useOpenSet(key: string, fallback: string[] = NONE) {
  const [saved, setSaved] = usePref<string[]>(key, fallback);
  const ids = asStrings(saved);
  const toggle = useCallback((id: string) => {
    const cur = asStrings(getPref<string[]>(key, fallback));
    setSaved(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }, [key, fallback, setSaved]);
  return { isOpen: (id: string) => ids.includes(id), toggle, setAll: setSaved };
}

const flat = (text: string): string => text.replace(/\s+/g, ' ').trim();

/**
 * What the summary says beyond the name. A request made from a flag is named after the start of its own text, so the
 * line would say the same thing twice: only what follows the name is left, and nothing when the two are the same.
 */
export function beyondName(name: string, summary: string): string {
  const said = flat(summary);
  const start = flat(name).replace(/(…|\.{3})$/, '').trimEnd();
  if (!start || !said.toLowerCase().startsWith(start.toLowerCase())) return said;
  // "Act" is not the start of "Action": the name has to end where a word of the summary ends.
  if (/[\p{L}\p{N}]/u.test(said.charAt(start.length))) return said;
  return said.slice(start.length).replace(/^[\s.,;:!?…–—-]+/, '');
}

/** One entry on one line (name + summary) that slides open into everything decided about it. */
export const EntryRow = memo(function EntryRow({ id, open, onToggle, depth = 0, omit = NONE, faded, children }: {
  id: string; open: boolean; onToggle: (id: string) => void; depth?: number;
  /** Schema fields already shown on the line. */
  omit?: string[];
  /** Not part of the story focus. */
  faded?: boolean;
  /** Controls at the end of the line. */
  children?: ReactNode;
}) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const written = usePlainText(e?.summary);
  const shown = useMemo(() => [...ON_LINE, ...omit], [omit]);
  if (!e) return null;
  const def = COLLECTION_BY_KEY[e.type];
  const name = asString(e.name) || id;
  const summary = beyondName(name, written);
  return (
    <li className={cx('inp-entry', open && 'is-open', flash && 'flash', e.status === 'cut' && 'is-cut', faded && 'is-unfocused')}>
      <div className="inp-line" style={depth ? { paddingLeft: `${0.5 + depth * 1.5}rem` } : undefined}>
        <button type="button" className="inp-twist" aria-expanded={open} aria-label={`${open ? 'Collapse' : 'Expand'} ${name}`} onClick={() => onToggle(id)}><Icon name="ChevronRight" size="sm" /></button>
        {/* Its picture where it has one: a face or a place is found faster than a name. */}
        {coverOf(e) ? <img className="inp-cover" src={coverOf(e)} alt="" /> : e.type === 'characters' ? <EntityTile entity={e} /> : <IconTile icon={def?.icon ?? 'Circle'} hue={def?.hue} size="sm" />}
        {open
          ? <div className="grow"><MarkdownEditor key={id} singleLine value={e.name} className="strong" label="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>
          : (
            <button type="button" className="inp-main" tabIndex={-1} onClick={() => onToggle(id)}>
              <span className="strong ent-name">{name}</span>{summary && <span className="muted inp-summary">{summary}</span>}
            </button>
          )}
        <EntityActions id={id} className="inp-quiet is-over" />
        <ReviewDot id={id} />
        <div className="row gap-1 inp-end">
          {children}
          {open && <StatusSelect status={e.status} onChange={(status) => { void patchEntity(id, { status }).catch(() => undefined); }} />}
          <IconButton size="sm" icon="PanelRight" label="Open in panel" className="inp-quiet" onClick={() => openEntity(id)} />
        </div>
      </div>
      <Slide open={open}><div className="inp-body" style={depth ? { paddingLeft: `${3.75 + depth * 1.5}rem` } : undefined}><EntitySheet id={id} omit={shown} dense /></div></Slide>
    </li>
  );
});
