// Small marks for entities: chips, links, status, branches, review dot, live flash.

import { memo, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import type { Hue, ReviewMark } from '../../shared/types.ts';
import { COLLECTION_BY_KEY, collectionOfId, MATURITY } from '../../shared/schema.ts';
import { useListed, useReviewing } from '../lib/changes.ts';
import { useEntity, useBadger } from '../lib/store.ts';
import { coverOf } from './cover.ts';
import { usePick } from './inPlace.ts';
import { openEntity } from '../lib/router.ts';
import { actorLabel, asString, asStrings, cx, plural, timeAgo } from '../lib/util.ts';
import { Chip } from '../ui/Chip.tsx';
import { Menu } from '../ui/Popover.tsx';
import { Icon } from '../ui/Icon.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import { KINDS } from '../views/review/changed.ts';

export const FLASH_MS = 2000;

/** True for about 2 s after someone else changes this entity. Put class "flash" on the element while true. */
export function useFlash(id: string | undefined): boolean {
  const at = useBadger((s) => (id ? s.flashes[id] : undefined));
  const [doneAt, setDoneAt] = useState<number | undefined>(() => (at && Date.now() - at > FLASH_MS ? at : undefined));
  const on = !!at && at !== doneAt;
  useEffect(() => {
    if (!at || at === doneAt) return;
    const t = setTimeout(() => setDoneAt(at), Math.max(0, at + FLASH_MS - Date.now()));
    return () => clearTimeout(t);
  }, [at, doneAt]);
  return on;
}

interface MarkOptions {
  /** Stays a dot: for diagrams and other places without room for a word. */
  small?: boolean;
  /** Counts as listed on the page, so "Accept these" covers it. Default true. */
  counted?: boolean;
}

/** Dot shown when an agent's change to this entity has not been reviewed yet. With the Changes switch on it says "Added" or "Changed". */
export function ReviewDot({ id, ...options }: { id: string } & MarkOptions) {
  const mark = useBadger((s) => s.review[id]);
  return mark ? <Mark id={id} mark={mark} {...options} /> : null;
}

/** The same word where there is no dot while the switch is off. */
export function ChangeChip({ id, ...options }: { id: string } & MarkOptions) {
  return useReviewing() ? <ReviewDot id={id} {...options} /> : null;
}

function Mark({ id, mark, small, counted = true }: { id: string; mark: ReviewMark } & MarkOptions) {
  const on = useReviewing();
  useListed(id, on && counted);
  const n = Array.isArray(mark.fields) ? mark.fields.length : 0;
  const text = `${actorLabel(mark.by)} ${mark.kind} this ${timeAgo(mark.at)}${mark.kind === 'updated' && n ? ` (${plural(n, 'field')})` : ''}. Not reviewed yet.`;
  if (on && !small) {
    const kind = KINDS.find((k) => k.value === mark.kind) ?? KINDS[1];
    return <Chip hue={kind.hue} title={text} className="chg-chip">{kind.label}</Chip>;
  }
  return <span className="ent-dot" role="img" aria-label={text} {...tipProps(text)} />;
}

export interface EntityChipProps {
  id: string;
  /** Adds a remove button. */
  onRemove?: () => void;
  /** Overrides what a click does: open the entry where the chip is (inPlace.ts), or else in the drawer. */
  onClick?: () => void;
  /** Hide the collection icon. An entry with a picture still shows it: that says which entry, not which collection. */
  noIcon?: boolean;
  outline?: boolean;
}

/** Pastel chip for an entity id: collection icon + name. Click opens it; unknown ids look broken. */
export const EntityChip = memo(function EntityChip({ id, onRemove, onClick, noIcon, outline }: EntityChipProps) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const ready = useBadger((s) => s.ready);
  const pick = usePick();
  const def = e ? COLLECTION_BY_KEY[e.type] : collectionOfId(id);
  if (!e) {
    return <Chip broken={ready} hue={def?.hue} icon="CircleAlert" onRemove={onRemove} removeLabel={`Remove ${id}`} title={`No entry with the id "${id}"`}>{id}</Chip>;
  }
  const name = asString(e.name) || id;
  return (
    <Chip
      hue={(e.type === 'branches' && (asString(e.color) as Hue)) || def?.hue}
      icon={noIcon ? undefined : def?.icon ?? 'Circle'}
      image={coverOf(e) || undefined}
      outline={outline}
      onClick={onClick ?? (() => (pick ?? openEntity)(id))}
      onRemove={onRemove}
      removeLabel={`Remove ${name}`}
      title={`${def?.singular ?? 'Entry'} · ${name}`}
      className={cx(flash && 'flash', e.status === 'cut' && 'is-cut')}
    >{name}</Chip>
  );
});

/** Plain text link to an entity, for use inside sentences. children override the name. */
export function EntityLink({ id, children }: { id: string; children?: ReactNode }) {
  const e = useEntity(id);
  const pick = usePick();
  if (!e) return <span className="ent-link is-broken" title={`No entry with the id "${id}"`}>{children ?? id}</span>;
  return (
    <button type="button" className="ent-link" onClick={(ev) => { ev.stopPropagation(); (pick ?? openEntity)(id); }}>
      {children ?? (asString(e.name) || id)}
    </button>
  );
}

/** Maturity as a chip (seed, developing, solid, locked, cut). */
export function StatusChip({ status }: { status: unknown }) {
  const m = MATURITY.find((x) => x.value === status) ?? MATURITY[0];
  return <Chip hue={m.hue} icon={m.value === 'locked' ? 'Lock' : undefined} title={m.help}>{m.label}</Chip>;
}

/** Maturity chip that opens a menu with an explanation of each level. */
export function StatusSelect({ status, onChange }: { status: unknown; onChange: (status: string) => void }) {
  const cur = MATURITY.find((x) => x.value === status) ?? MATURITY[0];
  return (
    <Menu
      label="Status"
      width="22rem"
      items={MATURITY.map((m) => ({
        label: <span className="stack gap-1"><span><Chip hue={m.hue}>{m.label}</Chip></span><span className="meta">{m.help}</span></span>,
        checked: m.value === cur.value,
        onSelect: () => onChange(m.value),
      }))}
      trigger={(p) => (
        <button type="button" className="ui-optsel" data-hue={cur.hue} aria-label={`Status: ${cur.label}`} {...p}>
          {cur.value === 'locked' && <Icon name="Lock" size="sm" />}
          <span>{cur.label}</span><Icon name="ChevronDown" size="sm" />
        </button>
      )}
    />
  );
}

/** The branches an entity belongs to, in each branch's own colour. Renders nothing for trunk entries. */
export function BranchChips({ ids }: { ids: unknown }) {
  const list = asStrings(ids);
  return list.length ? <>{list.map((id) => <EntityChip key={id} id={id} />)}</> : null;
}
