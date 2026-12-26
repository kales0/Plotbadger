// Cast, places, open questions and requests as readable lines that slide open in place.

import { Fragment, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { FieldDef, FieldOption } from '../../../shared/schema.ts';
import { FieldSelect, quickCreate, useFieldOptions } from '../../entity/index.ts';
import { focusTree, useStoryFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { navigate } from '../../lib/router.ts';
import { patchEntity, useCollection } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { FocusSplit } from '../../shell/FocusControl.tsx';
import { Button, IconButton, Section } from '../../ui/index.ts';
import { EntryRow, useOpenSet } from './inplace.tsx';

interface Line { e: Entity; depth: number }

const fieldOf = (type: CollectionKey, key: string): FieldDef => COLLECTION_BY_KEY[type].fields.find((f) => f.key === key)!;
const live = (list: Entity[]) => list.filter((e) => e.status !== 'cut');

/** Place among the choices of the field; anything else goes last. */
function rank(options: FieldOption[], value: unknown): number {
  const i = options.findIndex((o) => o.value === value);
  return i < 0 ? options.length : i;
}

/** A select field shown at the end of a line and changed right there. */
function Pick({ e, field, always }: { e: Entity; field: string; always?: boolean }) {
  const value = asString(e[field]);
  const def = COLLECTION_BY_KEY[e.type].fields.find((f) => f.key === field);
  if (!def || (!value && !always)) return null;
  return <FieldSelect def={def} placeholder={def.label} value={value} onChange={(v) => { void patchEntity(e.id, { [field]: v ?? null }).catch(() => undefined); }} />;
}

/** Lines with what is in the story focus first. A line moves together with the ones nested under it. */
function byFocus(lines: Line[], focus: StoryFocus): { lines: Line[]; split: string | undefined } {
  if (!focus.active) return { lines, split: undefined };
  const blocks: { rank: number; lines: Line[] }[] = [];
  for (const l of lines) {
    const rank = focus.rank(l.e.id);
    const last = blocks[blocks.length - 1];
    if (l.depth > 0 && last) { last.lines.push(l); last.rank = Math.min(last.rank, rank); } else blocks.push({ rank, lines: [l] });
  }
  blocks.sort((a, b) => a.rank - b.rank);
  const at = blocks.findIndex((b) => b.rank === 2);
  return { lines: blocks.flatMap((b) => b.lines), split: at > 0 ? blocks[at].lines[0].e.id : undefined };
}

function LineList({ type, title, lines: given, limit, omit, end, onMore }: {
  type: CollectionKey; title: string; lines: Line[]; limit: number; omit: string[]; end: (e: Entity, open: boolean) => ReactNode; onMore?: () => void;
}) {
  const def = COLLECTION_BY_KEY[type];
  const open = useOpenSet(`dash.open.${type}`);
  const [all, setAll] = useState(false);
  const focus = useStoryFocus();
  const { lines, split } = useMemo(() => byFocus(given, focus), [given, focus]);
  const shown = all ? lines : lines.slice(0, limit);
  const ids = shown.map((l) => l.e.id);
  const allOpen = ids.length > 0 && ids.every(open.isOpen);
  const add = async () => {
    const e = await quickCreate(type);
    if (e) { setAll(true); open.toggle(e.id); }
  };
  return (
    <Section
      title={title} icon={def.icon} hue={def.hue} count={lines.length} collapsible prefKey={`dash.${type}`}
      actions={(
        <>
          {ids.length > 1 && <Button size="sm" variant="ghost" onClick={() => open.setAll(allOpen ? [] : ids)}>{allOpen ? 'Collapse all' : 'Expand all'}</Button>}
          {onMore && <Button size="sm" variant="ghost" onClick={onMore}>Open page</Button>}
          <IconButton size="sm" icon="Plus" label={`New ${def.singular.toLowerCase()}`} onClick={() => { void add(); }} />
        </>
      )}
    >
      {lines.length === 0
        ? <p className="meta">No {title.toLowerCase()} yet</p>
        : <ul className="inp-list">{shown.map(({ e, depth }) => (
          <Fragment key={e.id}>
            {e.id === split && <li className="inp-entry"><FocusSplit label={focus.label} /></li>}
            <EntryRow id={e.id} depth={depth} open={open.isOpen(e.id)} onToggle={open.toggle} omit={omit} faded={focus.level(e.id) === 'out'}>{end(e, open.isOpen(e.id))}</EntryRow>
          </Fragment>
        ))}</ul>}
      {lines.length > limit && <Button size="sm" variant="ghost" className="dash-add" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${lines.length}`}</Button>}
    </Section>
  );
}

const ROLE_FIELD = fieldOf('characters', 'role');
const PRIORITY_FIELD = fieldOf('questions', 'priority');
const ROLE = ['role'];
const KIND = ['kind'];
const PRIORITY_STATE = ['priority', 'state'];
const STATE = ['state'];

export function CastList() {
  const characters = useCollection('characters');
  const roles = useFieldOptions(ROLE_FIELD);
  const lines = useMemo(() => live(characters)
    .sort((a, b) => rank(roles, a.role) - rank(roles, b.role))
    .map((e) => ({ e, depth: 0 })), [characters, roles]);
  return <LineList type="characters" title="Cast" lines={lines} limit={10} omit={ROLE} onMore={() => navigate('c', 'characters')} end={(e, open) => <Pick e={e} field="role" always={open} />} />;
}

/** Places under the place they are inside of. A place whose parent is missing or circular stays at the top. */
export function nestPlaces(places: Entity[]): Line[] {
  const known = new Set(places.map((e) => e.id));
  const inside = new Map<string, Entity[]>();
  for (const e of places) {
    const parent = known.has(asString(e.parent)) ? asString(e.parent) : '';
    inside.set(parent, [...(inside.get(parent) ?? []), e]);
  }
  const out: Line[] = [];
  const seen = new Set<string>();
  const walk = (e: Entity, depth: number) => {
    if (seen.has(e.id)) return;
    seen.add(e.id);
    out.push({ e, depth });
    for (const child of inside.get(e.id) ?? []) walk(child, depth + 1);
  };
  for (const e of inside.get('') ?? []) walk(e, 0);
  for (const e of places) walk(e, 0);
  return out;
}

export function PlaceList() {
  const locations = useCollection('locations');
  const focus = useStoryFocus();
  // Sorted before nesting, so that the rooms inside a place come in focus order as well.
  const lines = useMemo(() => nestPlaces(focusTree(live(locations), focus, (e) => asString(e.parent)).items), [locations, focus]);
  return <LineList type="locations" title="Places" lines={lines} limit={12} omit={KIND} onMore={() => navigate('map')} end={(e, open) => <Pick e={e} field="kind" always={open} />} />;
}

export function QuestionList() {
  const questions = useCollection('questions');
  const priorities = useFieldOptions(PRIORITY_FIELD);
  const lines = useMemo(() => live(questions)
    .filter((q) => q.state !== 'decided' && q.state !== 'deferred')
    .sort((a, b) => rank(priorities, a.priority) - rank(priorities, b.priority))
    .map((e) => ({ e, depth: 0 })), [questions, priorities]);
  return <LineList type="questions" title="Open questions" lines={lines} limit={5} omit={PRIORITY_STATE} onMore={() => navigate('c', 'questions')} end={(e) => <><Pick e={e} field="priority" always /><Pick e={e} field="state" always /></>} />;
}

/** Shown only while something is waiting for an agent. */
export function RequestList() {
  const requests = useCollection('requests');
  const lines = useMemo(() => live(requests).filter((r) => r.state !== 'done' && r.state !== 'dismissed').map((e) => ({ e, depth: 0 })), [requests]);
  if (!lines.length) return null;
  return <LineList type="requests" title="Open requests" lines={lines} limit={5} omit={STATE} onMore={() => navigate('review')} end={(e) => <Pick e={e} field="state" always />} />;
}
