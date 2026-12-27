// Every case as a file that opens in place and reads top to bottom.

import { memo, useCallback, useMemo } from 'react';
import type { CollectionKey, Entity } from '../../../shared/types.ts';
import { MATURITY } from '../../../shared/schema.ts';
import { EntityActions, EntityChip, EntityPicker, EntitySheet, FieldNotes, MarkdownEditor, NewButton, PickContext, RefField, ReviewDot, StatusSelect, useFlash, usePlainText } from '../../entity/index.ts';
import { Slide } from '../../entity/Slide.tsx';
import { useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings, cx, isEmpty, plural } from '../../lib/util.ts';
import { DeletedLine } from '../../shell/ChangesControl.tsx';
import { focusRows } from '../../shell/FocusControl.tsx';
import { Button, EmptyState, Icon, IconButton, tipProps } from '../../ui/index.ts';
import { removeFrom, setReveal } from './actions.ts';
import { DocFields, DocName, fieldsOf, FoldButton } from './Doc.tsx';
import { Warnings } from './linkKit.tsx';
import { evidenceCheck, secretWarnings, suspectsOf } from './model.ts';
import type { EvidenceState, Mystery } from './model.ts';
import { AddSuspect, Suspects } from './Suspects.tsx';

export interface CaseListState { sort: 'story' | 'name' | 'changed'; status: string[]; unresolved: boolean }
export const reviveCaseList = (raw: unknown): CaseListState => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return { sort: r.sort === 'name' || r.sort === 'changed' ? r.sort : 'story', status: asStrings(r.status), unresolved: r.unresolved === true };
};
const TYPES: CollectionKey[] = ['cases'];
export const CASE_STATUSES = MATURITY.filter((x) => x.value !== 'cut');

/** The whole story as a row of dots, acts apart, with the stretch this case is open for filled in. */
function CaseSpan({ e, m, nameOf }: { e: Entity; m: Mystery; nameOf: (id: string) => string }) {
  const from = m.rank.get(asString(e.opensIn));
  const to = m.rank.get(asString(e.resolvedIn));
  const outs = new Map<string, string[]>();
  for (const id of asStrings(e.secrets)) for (const b of m.secrets.get(id)?.outs ?? []) outs.set(b, [...(outs.get(b) ?? []), id]);
  if (!m.beats.length) return null;
  const secretBeats = [...outs.keys()].sort((a, b) => m.rank.get(a)! - m.rank.get(b)!);
  const marks: { beat: string; text: string }[] = [
    ...(from !== undefined ? [{ beat: asString(e.opensIn), text: from === to ? 'opens and is resolved' : 'opens' }] : []),
    ...(secretBeats.length ? [{ beat: secretBeats[0], text: secretBeats.length > 1 ? 'secrets come out' : 'secret comes out' }] : []),
    ...(to !== undefined && to !== from ? [{ beat: asString(e.resolvedIn), text: 'resolved' }] : []),
  ].sort((a, b) => m.rank.get(a.beat)! - m.rank.get(b.beat)!);
  return (
    <div className="mys-span" style={{ paddingBottom: `${marks.length * 1.125}rem` }}>
      {m.acts.map((g, i) => (
        <div key={`${g.act?.id ?? ''}:${i}`} className="mys-span-act" style={{ flexGrow: g.beats.length }}>
          <span className="meta truncate">{g.act ? nameOf(g.act.id) : 'No act'}</span>
          <div className="mys-span-beats">
            {g.beats.map((b) => {
              const r = m.rank.get(b.id)!;
              const open = from !== undefined && (to !== undefined ? r >= from && r <= to : r === from);
              const secret = outs.get(b.id);
              const what = [asString(b.name), r === from ? 'case opens' : '', r === to ? 'case resolved' : '', ...(secret ?? []).map((s) => `${nameOf(s)} comes out`)].filter(Boolean);
              return <span key={b.id} className={cx('mys-span-beat', open && 'is-open', r === from && 'is-first', r === to && 'is-last', secret && 'has-secret')} {...tipProps(<>{what.map((w) => <div key={w}>{w}</div>)}</>)}>
                  {secret ? <Icon name="KeyRound" size="sm" /> : <i />}
                  {marks.map((k, n) => (k.beat === b.id ? <span key={k.text} className={cx('mys-span-word meta', r * 2 >= m.beats.length && 'is-end')} style={{ top: `${1 + n * 1.125}rem` }}>{k.text}</span> : null))}
                </span>;
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

function Evidence({ e, check }: { e: Entity; check: (id: string, resolvedIn: string | undefined) => EvidenceState }) {
  const ids = asStrings(e.evidence);
  return (
    <div className="row wrap gap-2">
      {ids.map((id) => {
        const state = check(id, asString(e.resolvedIn) || undefined);
        return (
          <span key={id} className="row gap-1">
            <EntityChip id={id} onRemove={() => removeFrom(e.id, 'evidence', id)} />
            {!state.ok && <Warnings reasons={[state.why]} />}
          </span>
        );
      })}
      <EntityPicker multi to={['clues', 'items']} value={ids} onChange={(next) => { void patchEntity(e.id, { evidence: next.length ? next : null }).catch(() => undefined); }}
        trigger={(p) => <IconButton icon="Plus" size="sm" label="Add evidence" {...p} />} />
    </div>
  );
}

function CaseSecrets({ e, m }: { e: Entity; m: Mystery }) {
  const ids = asStrings(e.secrets);
  return (
    <ul className="mys-casesecrets">
      {ids.map((id) => {
        const s = m.secrets.get(id);
        return (
          <li key={id} className="row wrap gap-2">
            <EntityChip id={id} onRemove={() => removeFrom(e.id, 'secrets', id)} />
            {s && (
              <>
                <span className="doc-label">comes out in</span>
                <RefField to={['beats']} value={s.out} placeholder="Choose beat…" onChange={(b) => setReveal(id, b ?? null)} />
                {secretWarnings(s).length ? <Warnings reasons={secretWarnings(s)} /> : <span className="meta">{plural(s.support.length, 'clue')}</span>}
              </>
            )}
          </li>
        );
      })}
      <li>
        <EntityPicker multi to={['secrets']} value={ids} onChange={(next) => { void patchEntity(e.id, { secrets: next.length ? next : null }).catch(() => undefined); }}
          trigger={(p) => <Button variant="ghost" size="sm" icon="Plus" className="ent-add" {...p}>Add secret</Button>} />
      </li>
    </ul>
  );
}

/** Laid out by the file itself. The rest of the case comes after it. */
const IN_FILE = ['name', 'status', 'story', 'summary', 'question', 'opensIn', 'resolvedIn', 'truth', 'client', 'victims', 'culprits', 'suspects', 'evidence', 'secrets', 'resolution', 'aftermath'];
/** Where the changes to these are written; the fields in between mark their own. */
const IN_HEAD = ['name', 'status', 'question', 'opensIn', 'resolvedIn'];
const LOOKS = ['summary'];
const TRUTH = ['truth'];
const SUSPECTS = ['suspects'];
const EVIDENCE = ['evidence'];
const SECRETS = ['secrets'];
const saveText = (id: string, key: string) => (v: string) => patchEntity(id, { [key]: v.trim() ? v : null });

const CaseRow = memo(function CaseRow({ e, m, open, faded, onToggle, nameOf, check }: {
  faded: boolean; e: Entity; m: Mystery; open: boolean; onToggle: (id: string) => void; nameOf: (id: string) => string; check: (id: string, resolvedIn: string | undefined) => EvidenceState;
}) {
  const flash = useFlash(e.id);
  const summary = usePlainText(asString(e.summary));
  const question = usePlainText(asString(e.question));
  const suspects = suspectsOf(e);
  const evidence = asStrings(e.evidence);
  const secrets = asStrings(e.secrets);
  const missing = evidence.map((id) => ({ id, s: check(id, asString(e.resolvedIn) || undefined) })).filter((x) => !x.s.ok);

  const has = (key: string) => !isEmpty(e[key]);
  const people = ['client', 'victims', 'culprits'];
  const tail = ['resolution', 'aftermath', ...people, 'evidence', 'secrets'].filter((k) => ['resolution', 'aftermath'].includes(k) || !has(k));
  return (
    <article className={cx('mys-case', open && 'is-open', faded && 'is-unfocused', flash && 'flash')} data-hue="lavender" data-case={e.id}>
      <header className="mys-case-head" onClick={(ev) => { if (!(ev.target as Element).closest('button, a, textarea, input, [role=textbox]')) onToggle(e.id); }}>
        <FoldButton open={open} name={asString(e.name)} onClick={() => onToggle(e.id)} />
        <div className="grow stack gap-1">
          <div className="row wrap gap-2">
            {open ? <div className="mys-case-name"><DocName e={e} /></div> : <button type="button" className="mys-case-name head" onClick={() => onToggle(e.id)}>{asString(e.name) || e.id}</button>}
            <StatusSelect status={e.status} onChange={(status) => { void patchEntity(e.id, { status }).catch(() => undefined); }} />
            <ReviewDot id={e.id} />
          </div>
          {open
            ? <MarkdownEditor singleLine value={e.question} className="title" label="The question" placeholder="What is the question?" onChange={saveText(e.id, 'question')} />
            : <>
              {question && <p className="title">{question}</p>}
              {summary && <p className="muted clamp-3">{summary}</p>}
              {(suspects.length > 0 || secrets.length > 0 || evidence.length > 0) && (
                <p className="meta row wrap gap-3">
                  {suspects.length > 0 && <span>{plural(suspects.length, 'suspect')}</span>}
                  {secrets.length > 0 && <span>{plural(secrets.length, 'secret')}</span>}
                  {evidence.length > 0 && <span>{plural(evidence.length, 'piece')} of evidence</span>}
                </p>
              )}
              <Warnings reasons={missing.map((x) => `${nameOf(x.id)}: ${x.s.ok ? '' : x.s.why}`)} />
            </>}
        </div>
        <CaseSpan e={e} m={m} nameOf={nameOf} />
        <EntityActions id={e.id} className="ent-quiet" />
        <IconButton icon="PanelRight" size="sm" label="Open in panel" className="ent-quiet" onClick={() => openEntity(e.id)} />
      </header>
      <Slide open={open}>
        <div className="mys-case-body">
          <FieldNotes id={e.id} keys={IN_HEAD} />
          <div className="row wrap gap-3">
            <span className="row gap-1"><span className="doc-label">Opens in</span><RefField to={['beats']} value={e.opensIn} placeholder="Choose beat…" onChange={(b) => { void patchEntity(e.id, { opensIn: b ?? null }).catch(() => undefined); }} /></span>
            <Icon name="ArrowRight" size="sm" className="faint" />
            <span className="row gap-1"><span className="doc-label">Resolved in</span><RefField to={['beats']} value={e.resolvedIn} placeholder="Choose beat…" onChange={(b) => { void patchEntity(e.id, { resolvedIn: b ?? null }).catch(() => undefined); }} /></span>
          </div>
          <div className="mys-sides">
            <div><span className="doc-label">What it looks like</span><MarkdownEditor value={e.summary} label="What it looks like" placeholder="Not written yet" onChange={saveText(e.id, 'summary')} /><FieldNotes id={e.id} keys={LOOKS} /></div>
            <div data-hue="rose"><span className="doc-label">What really happened</span><MarkdownEditor value={e.truth} label="What really happened" placeholder="Not written yet" onChange={saveText(e.id, 'truth')} /><FieldNotes id={e.id} keys={TRUTH} /></div>
          </div>
          {people.some(has) && <DocFields e={e} fields={fieldsOf(e, people.filter(has))} />}
          {suspects.length > 0 && <Suspects e={e} />}
          <FieldNotes id={e.id} keys={SUSPECTS} />
          {evidence.length > 0 && <div><span className="doc-label">Key evidence</span><Evidence e={e} check={check} /><FieldNotes id={e.id} keys={EVIDENCE} /></div>}
          {secrets.length > 0 && <div><span className="doc-label">What is hidden</span><CaseSecrets e={e} m={m} /><FieldNotes id={e.id} keys={SECRETS} /></div>}
          <DocFields e={e} fields={fieldsOf(e, tail)} extra={suspects.length ? undefined : <AddSuspect e={e} chip />} />
          <EntitySheet id={e.id} omit={IN_FILE} marked={IN_FILE} dense />
        </div>
      </Slide>
    </article>
  );
});

export function CaseFiles({ m, state, search, open, setOpen, nameOf, onClear }: {
  m: Mystery; state: CaseListState; search: string; open: string[]; setOpen: (ids: string[]) => void; nameOf: (id: string) => string; onClear: () => void;
}) {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const check = useMemo(() => evidenceCheck(index, branch, m), [index, branch, m]);
  const focus = useViewFocus();
  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    const text = (c: Entity) => [c.name, c.question, c.summary, c.truth, c.resolution, ...suspectsOf(c).map((s) => nameOf(asString(s.who)))].map(asString).join('\n').toLowerCase();
    const kept = m.cases.filter((c) => (!state.status.length || state.status.includes(asString(c.status) || 'seed')) && (!state.unresolved || !m.rank.has(asString(c.resolvedIn))) && (!q || text(c).includes(q)));
    if (state.sort === 'name') kept.sort((a, b) => asString(a.name).localeCompare(asString(b.name)));
    if (state.sort === 'changed') kept.sort((a, b) => asString(b.updatedAt).localeCompare(asString(a.updatedAt)));
    return focus.sort(kept);
  }, [m, state, search, nameOf, focus]);
  // The name of another case that is in the list: its file opens here, and the list moves to it. Anything else has its own page.
  const pick = useCallback((id: string) => {
    if (!list.some((c) => c.id === id)) { showEntry(id); return; }
    if (!open.includes(id)) setOpen([...open, id]);
    window.setTimeout(() => document.querySelector(`.mys-cases [data-case="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 80);
  }, [list, open, setOpen]);
  // Keeps the rows from re-rendering when another one opens.
  const toggle = useMemo(() => (id: string) => setOpen(open.includes(id) ? open.filter((x) => x !== id) : [...open, id]), [open, setOpen]);

  if (!m.cases.length) return <div className="view-body"><EmptyState icon="FolderSearch" hue="lavender" title="No cases yet" actions={<NewButton type="cases">New case</NewButton>} /></div>;
  if (!list.length) return <div className="view-body"><EmptyState icon="Search" title="Nothing matches" actions={<Button onClick={onClear}>Clear search and filters</Button>} /></div>;
  return (
    <PickContext.Provider value={pick}>
    <div className="view-body">
      <div className="mys-cases">
        {focusRows(list, focus, (e) => <CaseRow key={e.id} e={e} m={m} open={open.includes(e.id)} faded={focus.level(e.id) === 'out'} onToggle={toggle} nameOf={nameOf} check={check} />)}
        <DeletedLine types={TYPES} />
      </div>
    </div>
    </PickContext.Provider>
  );
}
