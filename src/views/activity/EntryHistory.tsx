// Every version of one entry on a line, newest at the top. Each stop is a version that can be read and restored.

import { memo, useCallback, useMemo, useState } from 'react';
import type { CollectionKey, Entity, HistoryEntry } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { AuthorBadge, changedFields, EntityPicker } from '../../entity/index.ts';
import { useNow } from '../../lib/hooks.ts';
import { openEntity, setQuery, useRoute } from '../../lib/router.ts';
import { restoreHistory, useBadger } from '../../lib/store.ts';
import { actorLabel, asString, asStrings, cx, fullDate, isAgent, plural, timeAgo } from '../../lib/util.ts';
import { Button, Chip, confirm, EmptyState, IconButton, Spinner } from '../../ui/index.ts';
import { ChangeText, EntryText, hasTextChange, Slide, TextLayoutToggle } from '../review/ChangeView.tsx';
import { labelOf } from '../review/fields.ts';
import { countOptions, FilterMenu } from '../review/FilterMenu.tsx';
import { useHistory } from './history.ts';
import { clock, dayLabel, typeOf, verbOf } from './log.ts';

const same = (a: Entity | null | undefined, b: Entity | null | undefined): boolean => !!a && !!b && changedFields(a, b).length === 0;

interface Version {
  h: HistoryEntry;
  fields: string[];
  /** History entry whose earlier state is this version. Undefined when it is current, a removal, or cannot be brought back. */
  restoreWith?: string;
  current: boolean;
}

/** The server restores "the state before entry X", so a version is reached through the entry that follows it. */
function toVersions(entries: HistoryEntry[], now: Entity | undefined): Version[] {
  return entries.map((h, i) => {
    const next = entries[i - 1];
    return {
      h, current: i === 0 && !!now && !!h.after,
      fields: asStrings(h.fields).length ? asStrings(h.fields) : changedFields(h.before, h.after),
      restoreWith: next && !same(h.after, now) && same(next.before, h.after) ? next.entryId : undefined,
    };
  });
}

async function restoreVersion(id: string, entryId: string, at: string, gone: boolean): Promise<void> {
  const yes = await confirm({
    title: 'Restore this version?',
    message: `${gone ? 'The entry comes back' : 'The entry goes back to'} ${gone ? 'as' : 'how'} it was on ${fullDate(at)}. The versions after it stay in this list.`,
    confirmLabel: 'Restore',
  });
  if (yes) await restoreHistory(id, entryId).catch(() => undefined);
}

const Stop = memo(function Stop({ id, v, open, age, gone, onToggle }: { id: string; v: Version; open: boolean; age: string; gone: boolean; onToggle: (entryId: string) => void }) {
  const { h, fields, restoreWith, current } = v;
  const type = typeOf(h);
  const verb = verbOf(h);
  const said = verb === 'changed' ? `changed ${fields.map((f) => labelOf(type, f)).join(', ') || 'nothing visible'}` : verb === 'created' ? 'created it' : verb === 'removed' ? 'removed it' : 'restored an earlier version';
  return (
    <li className={cx('ah-stop', open && 'is-open')}>
      <span className="af-dot" data-hue={isAgent(h.by) ? 'teal' : 'lavender'} />
      <div className="ah-top">
        <button type="button" className="ah-main" aria-expanded={open} onClick={() => onToggle(h.entryId)}>
          <time className="meta af-time" dateTime={h.at} title={fullDate(h.at)}>{clock(h.at)}</time>
          <AuthorBadge by={h.by} />
          <span className="grow ah-said">{said}</span>
          {current && <Chip hue="mint">Current</Chip>}
          <span className="meta">{age}</span>
        </button>
        <IconButton size="sm" icon="ChevronRight" label={open ? 'Hide what changed' : 'Show what changed'} aria-expanded={open} className={cx('af-chevron', open && 'is-open')} onClick={() => onToggle(h.entryId)} />
      </div>
      <Slide open={open}>
        <div className="af-body">
          <ChangeText type={type} before={h.before} after={h.after} fields={verb === 'removed' ? undefined : h.fields} />
          <div className="row wrap gap-2">
            {restoreWith && <Button size="sm" icon="Undo2" onClick={() => { void restoreVersion(id, restoreWith, h.at, gone); }}>Restore this version</Button>}
            <span className="spacer" />
            {hasTextChange(type, h.before, h.after, h.fields) && <TextLayoutToggle />}
          </div>
        </div>
      </Slide>
    </li>
  );
});

function Line({ id }: { id: string }) {
  const { entries, error, retry } = useHistory(id);
  const entity = useBadger((s) => (id === 'project' ? (s.project as unknown as Entity) : s.entities[id]));
  const now = useNow();
  const [who, setWho] = useState<string[]>([]);
  const [field, setField] = useState<string[]>([]);
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback((entryId: string) => setOpen((s) => { const next = new Set(s); if (!next.delete(entryId)) next.add(entryId); return next; }), []);

  const versions = useMemo(() => toVersions(entries ?? [], entity), [entries, entity]);
  const type = id === 'project' ? 'project' as const : versions[0] ? typeOf(versions[0].h) : undefined;
  const shown = versions.filter((v) => (!who.length || who.includes(v.h.by)) && (!field.length || v.fields.some((f) => field.includes(f))));
  const byDay = new Map<string, Version[]>();
  for (const v of shown) { const d = dayLabel(v.h.at, now); byDay.set(d, [...(byDay.get(d) ?? []), v]); }

  if (error && !entries) return <p className="meta">Could not load the history: {error} <Button size="sm" variant="ghost" onClick={retry}>Try again</Button></p>;
  if (!entries) return <Spinner />;
  if (!entries.length) return <EmptyState compact icon="History" title="No changes recorded for this entry" />;

  const first = entries[entries.length - 1];
  const filtering = who.length + field.length > 0;
  const anyOpen = open.size > 0;
  return (
    <>
      <div className="ui-toolbar">
        <span className="meta">{filtering ? `${shown.length} of ${versions.length}` : plural(versions.length, 'version')}</span>
        <FilterMenu label="Who" value={who} onChange={setWho} options={countOptions(versions.map((v) => v.h.by), (v) => ({ label: actorLabel(v), hue: isAgent(v) ? 'teal' : 'lavender' }))} />
        <FilterMenu label="What changed" value={field} onChange={setField} options={countOptions(versions.filter((v) => verbOf(v.h) === 'changed').flatMap((v) => v.fields), (f) => ({ label: labelOf(type, f) }))} />
        {filtering && <Button size="sm" variant="ghost" icon="X" onClick={() => { setWho([]); setField([]); }}>Clear</Button>}
        <span className="spacer" />
        <Button size="sm" variant="ghost" onClick={() => setOpen(new Set(anyOpen ? [] : shown.map((v) => v.h.entryId)))}>{anyOpen ? 'Collapse all' : 'Expand all'}</Button>
      </div>
      {!shown.length && <EmptyState compact icon="Search" title="Nothing matches" />}
      {[...byDay].map(([day, list]) => (
        <section key={day} className="af-day">
          <h2 className="title af-day-head">{day}</h2>
          <ol className="af-line">
            {list.map((v) => <Stop key={v.h.entryId} id={id} v={v} open={open.has(v.h.entryId)} age={timeAgo(v.h.at, now)} gone={!entity} onToggle={toggle} />)}
          </ol>
        </section>
      ))}
      {first.before && !filtering && (
        <section className="af-day">
          <h2 className="title af-day-head">Before the first recorded change</h2>
          <div className="ah-origin">
            <EntryText entity={first.before} type={type} />
            {!same(first.before, entity) && <span><Button size="sm" icon="Undo2" onClick={() => { void restoreVersion(id, first.entryId, first.at, !entity); }}>Restore this version</Button></span>}
          </div>
        </section>
      )}
    </>
  );
}

export function EntryHistory() {
  const id = asString(useRoute().query.id);
  const entity = useBadger((s) => (id ? s.entities[id] : undefined));
  // An entry that has been removed still has a history, and the log knows its name.
  const logged = useBadger((s) => (id && !s.entities[id] ? s.activity.find((a) => a.id === id) : undefined));
  const type = entity?.type ?? (logged ? typeOf(logged) : undefined);
  const def = type && type !== 'project' ? COLLECTION_BY_KEY[type as CollectionKey] : undefined;
  const name = id === 'project' ? 'Project bible' : asString(entity?.name) || asString(logged?.name) || id;
  const pick = (primary: boolean) => (
    <EntityPicker
      value={id ? [id] : []} allowCreate={false} placeholder="Search entries" onChange={(ids) => { if (ids[0]) setQuery({ id: ids[0] }); }}
      trigger={(p) => <Button icon="Search" variant={primary ? 'primary' : 'soft'} {...p}>{primary ? 'Choose an entry' : 'Choose another'}</Button>}
    />
  );
  if (!id) return <EmptyState icon="History" hue="sky" title="No entry chosen" actions={<>{pick(true)}<Button icon="BookMarked" onClick={() => setQuery({ id: 'project' })}>Project bible</Button></>} />;
  return (
    <div className="view-body av-body">
      <div className="av-page">
        <div className="ui-toolbar av-tools">
          <Chip hue={id === 'project' ? 'peach' : def?.hue} icon={id === 'project' ? 'BookMarked' : def?.icon} outline={!entity && id !== 'project'}>{name}</Chip>
          {!entity && id !== 'project' && <span className="muted">Removed</span>}
          {entity && <Button size="sm" variant="ghost" icon="Maximize2" onClick={() => openEntity(id)}>Open full view</Button>}
          <span className="spacer" />
          {pick(false)}
        </div>
        <Line key={id} id={id} />
      </div>
    </div>
  );
}
