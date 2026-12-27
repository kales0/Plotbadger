// An entry you can read where it is listed: a row that opens downward into its full content, with every
// piece editable on click. Used by the Playthrough and Map views.

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { Hue } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { coverOf, EntityActions, EntityChip, EntitySheet, EntityTile, MarkdownEditor, ReviewDot, Slide, useFlash, usePlainText } from '../../entity/index.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Badge, Button, Chip, Icon, IconButton, Menu } from '../../ui/index.ts';
import './Entry.css';

const NONE: string[] = [];

export interface OpenSet { has: (key: string) => boolean; toggle: (key: string) => void; add: (keys: string[]) => void; remove: (keys: string[]) => void }

/** Which rows are open, remembered per project. */
export function useOpenSet(prefKey: string): OpenSet {
  const [saved, setSaved] = usePref<string[]>(prefKey, NONE);
  return useMemo(() => {
    const keys = asStrings(saved);
    const set = new Set(keys);
    return {
      has: (k) => set.has(k),
      toggle: (k) => setSaved(set.has(k) ? keys.filter((x) => x !== k) : [...keys, k]),
      add: (list) => setSaved([...new Set([...keys, ...list])]),
      remove: (list) => setSaved(keys.filter((x) => !list.includes(x))),
    };
  }, [saved, setSaved]);
}

/** Expand all / Collapse all for a list of rows. */
export function ExpandAll({ keys, open }: { keys: string[]; open: OpenSet }) {
  if (keys.length < 2) return null;
  const all = keys.every(open.has);
  return <Button size="sm" variant="ghost" icon={all ? 'ChevronUp' : 'ChevronDown'} onClick={() => (all ? open.remove(keys) : open.add(keys))}>{all ? 'Collapse all' : 'Expand all'}</Button>;
}

// ───────────────────────── the row ─────────────────────────

/** The row itself shows the name; the page around it already is the story line. */
export const ROW_OMIT = ['name', 'story'];

export interface EntryRowProps {
  id: string;
  open: boolean;
  onToggle: () => void;
  /** Chips and buttons at the right of the name. */
  aside?: ReactNode;
  /** A line under the name: where it comes from, why it is blocked. */
  note?: ReactNode;
  /** Replaces the collection icon. */
  icon?: string;
  hue?: Hue;
  /** Always visible, under the summary. */
  children?: ReactNode;
  /** Fields of the full content that are shown elsewhere. Keep the array stable. */
  omit?: string[];
  quiet?: boolean;
}

export function EntryRow({ id, open, onToggle, aside, note, icon, hue, children, omit = ROW_OMIT, quiet }: EntryRowProps) {
  const entity = useEntity(id);
  const flash = useFlash(id);
  const summary = usePlainText(entity?.summary ?? '');
  const def = entity ? COLLECTION_BY_KEY[entity.type] : undefined;
  if (!entity || !def) return <div className="en-row" data-entry={id}><div className="en-head"><EntityChip id={id} />{aside}</div>{note && <div className="en-note meta">{note}</div>}</div>;
  const name = asString(entity.name) || id;
  const cover = coverOf(entity);
  // A character is known by its face: without a picture its drawn stand-in takes the picture's place.
  const person = entity.type === 'characters' && !icon && !cover;
  return (
    <div className={cx('en-row', (cover || person) && 'has-thumb', open && 'is-open', quiet && 'is-quiet', flash && 'flash', entity.status === 'cut' && 'is-cut')} data-hue={hue ?? def.hue} data-entry={id}>
      <div className="en-head">
        <button type="button" className="en-toggle" aria-expanded={open} aria-label={`${open ? 'Close' : 'Open'} ${name}`} onClick={onToggle}>
          <Icon name="ChevronRight" size="sm" className="en-chevron" />
          {cover && !icon ? <img className="en-thumb" src={cover} alt="" loading="lazy" draggable={false} /> : person ? <EntityTile entity={entity} className="en-thumb" /> : <span className="en-icon"><Icon name={icon ?? def.icon} /></span>}
          {!open && <span className="en-name">{name}</span>}
        </button>
        {open && <div className="en-rename"><MarkdownEditor singleLine value={entity.name} label="Name" placeholder="Name" className="strong" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} /></div>}
        <ReviewDot id={id} />
        {aside && <div className="en-aside">{aside}</div>}
        <span className="en-panel">
          <EntityActions id={id} />
          <IconButton icon="PanelRight" size="sm" label="Open in panel" onClick={() => openEntity(id)} />
        </span>
      </div>
      {note && <div className="en-note meta">{note}</div>}
      {!open && summary && <p className="en-summary clamp-2">{summary}</p>}
      {children}
      <Slide open={open}><div className="en-in"><EntitySheet id={id} omit={omit} dense /></div></Slide>
    </div>
  );
}

// ───────────────────────── filters ─────────────────────────

export interface FilterOption { value: string; label: string; hue?: Hue }

export function FilterMenu({ label, options, value, onChange }: { label: string; options: FilterOption[]; value: string[]; onChange: (value: string[]) => void }) {
  if (!options.length) return null;
  return (
    <Menu
      label={`Filter by ${label.toLowerCase()}`}
      items={[
        ...options.map((o) => ({
          label: <Chip hue={o.hue ?? 'slate'}>{o.label}</Chip>, checked: value.includes(o.value), keepOpen: true,
          onSelect: () => onChange(value.includes(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value]),
        })),
        ...(value.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => onChange([]) }] : []),
      ]}
      trigger={(p) => <Button variant="ghost" size="sm" iconEnd="ChevronDown" {...p}>{label}{value.length > 0 && <> <Badge solid>{value.length}</Badge></>}</Button>}
    />
  );
}
