// Entities in lists: the card and the table row. Memoised, because lists can hold hundreds.

import { memo } from 'react';
import type { MouseEvent, ReactNode } from 'react';
import type { Entity, Hue } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { optionLabel } from '../../shared/options.ts';
import { useIsSelected } from '../lib/router.ts';
import { mediaUrl } from '../lib/store.ts';
import { actorLabel, asRows, asString, asStrings, cx, fullDate, isEmpty, timeAgo } from '../lib/util.ts';
import { Chip, IconTile } from '../ui/Chip.tsx';
import { Icon } from '../ui/Icon.tsx';
import { BranchChips, EntityChip, ReviewDot, StatusChip, useFlash } from './EntityChip.tsx';
import { useOpenEntry } from './inPlace.ts';
import { usePlainText } from './Markdown.tsx';

function PlainField({ text, clamp }: { text: unknown; clamp: string }) {
  return <span className={clamp}>{usePlainText(text)}</span>;
}

/** One schema field, read-only and compact, for cards and table cells. Renders nothing when empty. */
export function FieldValue({ def, value, max = 3, clamp = 'clamp-2' }: { def: FieldDef; value: unknown; max?: number; clamp?: string }): ReactNode {
  if (isEmpty(value)) return null;
  switch (def.type) {
    case 'select': {
      const o = def.options?.find((x) => x.value === value);
      return <Chip hue={o?.hue ?? (def.key === 'color' ? (asString(value) as Hue) : 'slate')}>{optionLabel(def, value)}</Chip>;
    }
    case 'ref': return <EntityChip id={asString(value)} />;
    case 'refs': {
      const ids = asStrings(value);
      return (
        <>
          {ids.slice(0, max).map((id) => <EntityChip key={id} id={id} />)}
          {ids.length > max && <span className="meta">+{ids.length - max}</span>}
        </>
      );
    }
    case 'tags': return asStrings(value).slice(0, max).map((t) => <Chip key={t} outline>{t}</Chip>);
    case 'bool': return <Chip>{def.label}</Chip>;
    case 'list': return <PlainField text={asStrings(value).join(' · ')} clamp={clamp} />;
    case 'objects': return <span className="meta">{asRows(value).length} {def.label.toLowerCase()}</span>;
    default: return <PlainField text={value} clamp={clamp} />;
  }
}

const CHIPPY: FieldDef['type'][] = ['select', 'ref', 'refs', 'bool', 'tags'];

export interface EntityCardProps {
  entity: Entity;
  /** Field keys to leave out, e.g. the one the list is grouped by. */
  hideFields?: string[];
  /** Name, status and summary only. */
  compact?: boolean;
  /** Overrides what a click does: open the entry where the card is (inPlace.ts), or else go to it on its own page. */
  onClick?: (id: string) => void;
  /** Extra content at the bottom of the card. */
  children?: ReactNode;
  className?: string;
}

/** Card for any entity: hue accent, thumbnail, name, summary, key fields, status, review dot, live flash. */
export const EntityCard = memo(function EntityCard({ entity: e, hideFields, compact, onClick, children, className }: EntityCardProps) {
  const def = COLLECTION_BY_KEY[e.type];
  const flash = useFlash(e.id);
  const selected = useIsSelected(e.id);
  const summary = usePlainText(e.summary);
  const hue = (e.type === 'branches' && (asString(e.color) as Hue)) || def?.hue || 'slate';
  const cover = compact ? undefined : asRows<{ src?: unknown }>(e.images)[0];
  const fields = compact ? [] : (def?.fields ?? []).filter((f) => f.card && !hideFields?.includes(f.key) && !isEmpty(e[f.key]));
  const chips = fields.filter((f) => CHIPPY.includes(f.type));
  const texts = fields.filter((f) => !CHIPPY.includes(f.type));
  const openNotes = asRows(e.notes).filter((n) => !n.resolved).length;
  const show = useOpenEntry();
  const open = () => (onClick ?? show)(e.id);
  // The name is the real button; clicking elsewhere on the card is a mouse convenience.
  const onCard = (ev: MouseEvent) => {
    if ((ev.target as Element).closest('button, a') || window.getSelection()?.isCollapsed === false) return;
    open();
  };
  return (
    <article className={cx('ui-card has-hue is-interactive ent-card', flash && 'flash', selected && 'is-selected', e.status === 'cut' && 'is-cut', className)} data-hue={hue} onClick={onCard}>
      {cover && <img className="ent-card-cover" src={mediaUrl(asString(cover.src))} alt="" loading="lazy" />}
      <div className="ent-card-body">
        <div className="ent-card-head">
          <IconTile icon={def?.icon ?? 'Circle'} hue={hue} size="sm" />
          <button type="button" className="title ent-name ent-card-name" onClick={open}>{asString(e.name) || e.id}</button>
          <ReviewDot id={e.id} />
        </div>
        {summary && <p className="muted clamp-3">{summary}</p>}
        {texts.map((f) => (
          <p key={f.key} className="ent-card-text"><span className="label">{f.label}</span> <FieldValue def={f} value={e[f.key]} /></p>
        ))}
        {chips.length > 0 && <div className="row wrap gap-1">{chips.map((f) => <FieldValue key={f.key} def={f} value={e[f.key]} />)}</div>}
        {children}
        <footer className="row wrap gap-1 ent-card-foot">
          <StatusChip status={e.status} />
          {e.type !== 'branches' && <BranchChips ids={e.branches} />}
          <span className="spacer" />
          {openNotes > 0 && <span className="meta row gap-1" title={`${openNotes} open note${openNotes === 1 ? '' : 's'}`}><Icon name="MessageSquare" size="sm" />{openNotes}</span>}
          {!!e.updatedAt && <span className="meta" title={`${fullDate(e.updatedAt)} by ${actorLabel(e.updatedBy)}`}>{timeAgo(e.updatedAt)}</span>}
        </footer>
      </div>
    </article>
  );
});

/** Table row for any entity: name + summary, the given schema columns, status, updated. Pair with EntityRowHead. */
export const EntityRow = memo(function EntityRow({ entity: e, columns, depth = 0, onClick }: { entity: Entity; columns: FieldDef[]; depth?: number; onClick?: (id: string) => void }) {
  const def = COLLECTION_BY_KEY[e.type];
  const flash = useFlash(e.id);
  const selected = useIsSelected(e.id);
  const summary = usePlainText(e.summary);
  const show = useOpenEntry();
  const open = () => (onClick ?? show)(e.id);
  return (
    <tr className={cx('ent-row', flash && 'flash', selected && 'is-selected', e.status === 'cut' && 'is-cut')} onClick={(ev) => { if (!(ev.target as Element).closest('button, a')) open(); }}>
      <td className="ent-row-main" style={depth ? { paddingLeft: `${0.75 + depth * 1.25}rem` } : undefined}>
        <div className="row gap-2">
          <IconTile icon={def?.icon ?? 'Circle'} hue={def?.hue} size="sm" />
          <div className="grow">
            <div className="row gap-2"><button type="button" className="ent-name strong truncate" onClick={open}>{asString(e.name) || e.id}</button><ReviewDot id={e.id} /></div>
            {summary && <div className="meta clamp-1">{summary}</div>}
          </div>
        </div>
      </td>
      {columns.map((f) => <td key={f.key}><div className="row wrap gap-1"><FieldValue def={f} value={e[f.key]} max={2} /></div></td>)}
      <td><StatusChip status={e.status} /></td>
      <td className="meta" title={fullDate(e.updatedAt)}>{timeAgo(e.updatedAt)}</td>
    </tr>
  );
});

/** Header row matching EntityRow. */
export function EntityRowHead({ columns }: { columns: FieldDef[] }) {
  return (
    <tr>
      <th scope="col">Name</th>
      {columns.map((f) => <th key={f.key} scope="col">{f.label}</th>)}
      <th scope="col">Status</th>
      <th scope="col">Updated</th>
    </tr>
  );
}
