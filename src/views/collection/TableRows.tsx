// The table layout: one line per entry, sortable headers, chosen columns.

import { memo } from 'react';
import type { ReactNode } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { CollectionDef } from '../../../shared/schema.ts';
import { BranchChips, EntityActions, EntityChip, EntitySheet, FieldValue, ReviewDot, SheetValue, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';
import { useIsSelected } from '../../lib/router.ts';
import { patchEntity } from '../../lib/store.ts';
import { asString, asStrings, cx, fullDate, isEmpty, timeAgo } from '../../lib/util.ts';
import { Chip, Icon, IconTile } from '../../ui/index.ts';
import { ChangedFields, ChangedInside, Check, INTERACTIVE, LinkPills, Marked } from './parts.tsx';
import type { PickLinks } from './parts.tsx';
import { columnOptions, fieldOf, naturalDesc, sortOptions } from './query.ts';
import type { SortKey } from './query.ts';
import type { RowInfo } from './rowInfo.ts';

export function TableHead({ def, columns, sort, onSort }: { def: CollectionDef; columns: string[]; sort: SortKey; onSort: (sort: SortKey) => void }) {
  const sorts = sortOptions(def);
  const names = columnOptions(def);
  const cell = (key: string, label: string) => {
    const option = sorts.find((o) => o.value === key);
    const on = sort.key === key;
    return (
      <th key={key} scope="col" aria-sort={on ? (sort.desc ? 'descending' : 'ascending') : undefined}>
        {option ? (
          <button type="button" className={cx('lst-sort', on && 'is-on')} onClick={() => onSort({ key, desc: on ? !sort.desc : naturalDesc(option.kind) })}>
            {label}{on && <Icon name={sort.desc ? 'ArrowDown' : 'ArrowUp'} size="sm" />}
          </button>
        ) : label}
      </th>
    );
  };
  return <thead><tr><th aria-label="Select" className="lst-checkcell" />{cell('name', 'Name')}{columns.map((key) => cell(key, names.find((o) => o.value === key)?.label ?? key))}</tr></thead>;
}

function Summary({ text }: { text: unknown }) {
  return <span className="clamp-2 muted">{usePlainText(text)}</span>;
}

/** How many of a field's entries a cell names before it only counts the rest. */
const MAX_CHIPS = 2;

/** The row stays as it is while it is open, so the sheet below it leaves out only the name. */
const ON_ROW = ['name'];

export const TableRow = memo(function TableRow({ e, info, columns, checked, words, faded, group, open, onToggle, onSelect, onLinks }: {
  e: Entity; info: RowInfo | undefined; columns: string[]; checked: boolean; words: string[]; faded?: boolean;
  /** The entry its group is headed by, when the heading names one. */
  group?: string;
  open: boolean; onToggle: (id: string) => void;
  onSelect: (id: string, range: boolean) => void; onLinks: PickLinks;
}) {
  const { id } = e;
  const def = COLLECTION_BY_KEY[e.type];
  const flash = useFlash(id);
  const selected = useIsSelected(id);
  const name = asString(e.name) || id;
  /** The entries another column of this row names with a chip, or its group's heading does: Connections does not name them again. */
  const named = (): ReadonlySet<string> => {
    const ids = new Set<string>(group ? [group] : []);
    for (const key of columns) {
      const f = fieldOf(def, key);
      if (key === 'story') for (const beat of info?.beats.slice(0, MAX_CHIPS) ?? []) ids.add(beat);
      else if (f?.type === 'ref') ids.add(asString(e[key]));
      else if (f?.type === 'refs') for (const x of asStrings(e[key]).slice(0, MAX_CHIPS)) ids.add(x);
    }
    return ids;
  };
  const value = (key: string): ReactNode => {
    switch (key) {
      case 'summary': return <Summary text={e.summary} />;
      case 'status': return <StatusSelect status={e.status} onChange={(status) => { void patchEntity(id, { status }).catch(() => undefined); }} />;
      case 'branches': return <BranchChips ids={e.branches} />;
      case 'tags': return asStrings(e.tags).map((t) => <Chip key={t} outline>{t}</Chip>);
      case 'connections': return info && <LinkPills id={id} info={info} hidden={named()} onPick={onLinks} />;
      case 'story': return info && <>{info.beats.slice(0, MAX_CHIPS).map((b) => <EntityChip key={b} id={b} noIcon />)}{info.beats.length > MAX_CHIPS && <span className="meta">+{info.beats.length - MAX_CHIPS}</span>}</>;
      case 'updatedAt': case 'createdAt': return <span className="meta" title={fullDate(asString(e[key]))}>{timeAgo(asString(e[key]))}</span>;
    }
    const f = fieldOf(def, key);
    if (!f || isEmpty(e[key])) return null;
    return f.type === 'select' || f.type === 'ref' || f.type === 'number'
      ? <span className="sheet-fact"><SheetValue def={f} value={e[key]} entityId={id} onChange={(v) => patchEntity(id, { [key]: v ?? null })} /></span>
      : <FieldValue def={f} value={e[key]} max={MAX_CHIPS} />;
  };
  return (
    <>
    <tr className={cx('ent-row', flash && 'flash', selected && 'is-selected', checked && 'is-checked', e.status === 'cut' && 'is-cut', faded && 'is-unfocused')} data-row={id}
      onMouseDown={(ev) => { if (ev.shiftKey) ev.preventDefault(); }}
      onClick={(ev) => {
        if ((ev.target as Element).closest(INTERACTIVE)) return;
        if (ev.shiftKey || ev.ctrlKey || ev.metaKey) onSelect(id, ev.shiftKey);
        // As in the list: a click opens the entry under its row.
        else if (window.getSelection()?.isCollapsed !== false) onToggle(id);
      }}>
      <td className="lst-checkcell"><Check checked={checked} name={name} onToggle={(range) => onSelect(id, range)} /></td>
      <td className="ent-row-main">
        <div className="row gap-2">
          <IconTile icon={def.icon} hue={def.hue} size="sm" />
          <button type="button" className="ent-name strong" data-nav aria-expanded={open} onClick={() => onToggle(id)}><Marked text={name} words={words} /></button>
          <ReviewDot id={id} />
        </div>
        {/* Under the name, where a long list of fields has room. The open entry marks each changed field itself. */}
        <div className="lst-under">
          {!open && <ChangedFields id={id} />}
          {e.type === 'beats' && <ChangedInside id={id} />}
        </div>
        <EntityActions id={id} className="lst-openrow" />
        <button type="button" className="ui-iconbtn is-ghost is-sm lst-open lst-openrow" aria-expanded={open} aria-label={`${open ? 'Close' : 'Read'} ${name}`} onClick={() => onToggle(id)}><Icon name="ChevronDown" size="sm" /></button>
      </td>
      {columns.map((key) => <td key={key} className={key === 'summary' ? 'lst-wide' : undefined}><div className="row wrap gap-1">{value(key)}</div></td>)}
    </tr>
    {open && <tr><td colSpan={columns.length + 2} className="lst-opencell"><EntitySheet id={id} omit={ON_ROW} dense /></td></tr>}
    </>
  );
});
