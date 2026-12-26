// The full editor for one entity, generated from the schema. Hosted by the detail drawer; can be
// embedded in any view: <EntityEditor id={id} />.

import { lazy, memo, Suspense, useCallback, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { Entity, Hue } from '../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { inBranch } from '../../shared/graph.ts';
import { patchEntity, useEntity, useIndex, useBadger } from '../lib/store.ts';
import { useGlobalPref } from '../lib/prefs.ts';
import { closeEntity } from '../lib/router.ts';
import { actorLabel, asRows, asString, cx, fullDate, isEmpty, timeAgo } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { EmptyState, ErrorBoundary } from '../ui/Feedback.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Section } from '../ui/Layout.tsx';
import { Tooltip } from '../ui/Tooltip.tsx';
import { visibleBeats } from '../story/appearances.ts';
import { StorySpine } from '../story/StorySpine.tsx';
import { AgentFlag } from '../views/review/AskAgent.tsx';
import { FieldNotes } from './Changes.tsx';
import { copyWithToast, EntityActions } from './EntityActions.tsx';
import { StatusSelect, useFlash } from './EntityChip.tsx';
import { Backlinks } from './Connections.tsx';
import { RefsField } from './EntityPicker.tsx';
import { EntitySheet } from './EntitySheet.tsx';
import { FieldEditor, TagsEditor } from './FieldEditor.tsx';
import { HistoryPanel } from './HistoryPanel.tsx';
import { ImageStrip } from './ImageStrip.tsx';
import { LinksEditor, UrlList } from './Links.tsx';
import { MarkdownEditor } from './MarkdownEditor.tsx';
import { NotesThread } from './NotesThread.tsx';
import { OtherData, otherData } from './OtherData.tsx';
import { RationaleEditor } from './RationaleEditor.tsx';
import { connectionGroups, countConnections } from './relations.ts';
import { ReviewBanner } from './ReviewBanner.tsx';
import { storedValue } from './SheetFields.tsx';

// This lives with its view and pulls in code the editor does not need up front.
const MiniGraph = lazy(() => import('../views/graph/MiniGraph.tsx').then((m) => ({ default: m.MiniGraph })));

/** An extra that must never take the editor down with it: shows nothing while loading. */
function Extra({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return <ErrorBoundary label={label} resetKey={id}><Suspense fallback={null}>{children}</Suspense></ErrorBoundary>;
}

/** The picture of connections, for entries with enough of them to show a shape and few enough to read. */
function Neighbourhood({ id }: { id: string }) {
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const count = useMemo(() => {
    const near = new Set([...(index.out.get(id) ?? []).map((x) => x.to), ...(index.in.get(id) ?? []).map((x) => x.from)]);
    near.delete(id);
    return [...near].filter((x) => { const other = index.byId.get(x); return other && inBranch(other, branch, index); }).length;
  }, [id, index, branch]);
  return count >= 2 && count <= 12 ? <Extra label="The picture of connections" id={id}><MiniGraph id={id} height={16} /></Extra> : null;
}

const BLOCK_TYPES: FieldDef['type'][] = ['longtext', 'list', 'objects'];

/** Label + control for one schema field, laid out for the editor: short fields inline, long ones stacked. */
export const EditorField = memo(function EditorField({ def, value, entityId, onPatch }: { def: FieldDef; value: unknown; entityId: string; onPatch: (key: string, value: unknown) => Promise<unknown> }) {
  const block = BLOCK_TYPES.includes(def.type);
  const [editing, setEditing] = useState(false);
  const stacked = block && (!isEmpty(value) || editing || (Array.isArray(value) && value.length > 0));
  return (
    <div className={cx('ed-field', stacked && 'is-stacked')}>
      <div className="label ed-label">{def.help ? <Tooltip label={def.help}><span className="ed-help">{def.label}</span></Tooltip> : def.label}</div>
      <div className="ed-control">
        <FieldEditor def={def} value={value} entityId={entityId} onChange={(v) => onPatch(def.key, v)} onEditingChange={block ? setEditing : undefined} />
      </div>
    </div>
  );
});

function groupFields(fields: FieldDef[]): [string, FieldDef[]][] {
  const groups = new Map<string, FieldDef[]>();
  for (const f of fields) {
    const g = f.group ?? 'Details';
    groups.set(g, [...(groups.get(g) ?? []), f]);
  }
  return [...groups];
}

/** A deleted or unknown id, with a way back if an agent deleted it. */
function MissingEntity({ id }: { id: string }) {
  const mark = useBadger((s) => s.review[id]);
  return (
    <div className="ed">
      <ReviewBanner id={id} />
      <EmptyState icon="Unplug" hue={mark ? 'butter' : 'slate'} title={mark?.baseline ? `"${asString(mark.baseline.name)}" was deleted` : 'This entry does not exist'} actions={<Button onClick={closeEntity}>Close</Button>}>
        {mark ? <p>Revert brings it back.</p> : <p>There is no entry with the id <span className="mono">{id}</span>. It may have been deleted or renamed.</p>}
      </EmptyState>
    </div>
  );
}

export interface EntityEditorProps {
  id: string;
  /** Controls placed at the right end of the header (the drawer adds expand and close). */
  headerExtra?: ReactNode;
}

/** Complete, autosaving editor for one entity. */
export function EntityEditor({ id, headerExtra }: EntityEditorProps) {
  const e = useEntity(id);
  // Keyed so that drafts and scroll never carry over from one entity to the next.
  return e ? <Editor key={id} e={e} headerExtra={headerExtra} /> : (
    <>
      {headerExtra && <div className="row ed-missing-bar"><span className="spacer" />{headerExtra}</div>}
      <MissingEntity key={id} id={id} />
    </>
  );
}

/** The whole form: every field of the entry, filled in or not. */
function AllFields({ e, patch, root }: { e: Entity; patch: (key: string, value: unknown) => Promise<unknown>; root: HTMLElement | null }) {
  const { id, type } = e;
  const def = COLLECTION_BY_KEY[type];
  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const groups = useMemo(() => groupFields(def?.fields ?? []), [def]);
  const extra = useMemo(() => otherData(e), [e]);
  const pref = (name: string) => `${type}.${name}`;
  const connections = useMemo(() => countConnections(connectionGroups(id, index)), [id, index]);
  const beats = useMemo(() => visibleBeats(id, index, branch), [id, index, branch]);
  const openNotes = asRows(e.notes).filter((n) => !n.resolved).length;
  const filled = (fields: FieldDef[]) => fields.filter((f) => !isEmpty(e[f.key])).length;
  return (
    <>
      <div className="ed-lead">
        <div className="label ed-label">{def?.summaryLabel ?? 'Summary'}</div>
        <MarkdownEditor value={e.summary} onChange={(v) => patch('summary', v)} placeholder="One or two sentences" label={def?.summaryLabel ?? 'Summary'} />
      </div>
      {type === 'beats' ? <div className="ed-story"><StorySpine size="md" selected={id} /></div>
        : beats.length > 0 && <div className="ed-story"><span className="label">In the story</span><StorySpine size="md" highlight={beats} /></div>}
      <ImageStrip value={e.images} onChange={(v) => patch('images', v)} dropArea={root} />

      {groups.map(([name, fields]) => (
        <Section key={name} title={name} collapsible prefKey={pref(name)} hint={`${filled(fields)} of ${fields.length} filled`}>
          <div className="ed-fields">
            {fields.map((f) => <EditorField key={f.key} def={f} value={e[f.key]} entityId={id} onPatch={patch} />)}
          </div>
        </Section>
      ))}

      <Section title={def?.bodyLabel ?? 'Body'} collapsible prefKey={pref('body')}>
        <MarkdownEditor value={e.body} onChange={(v) => patch('body', v)} placeholder="Write freely. Markdown works, and [[ mentions another entry." label={def?.bodyLabel ?? 'Body'} />
      </Section>

      <Section title="Reasoning" icon="Route" hue="sky" collapsible prefKey={pref('rationale')} count={asRows(e.rationale?.chain).length}>
        <RationaleEditor value={e.rationale} onChange={(v) => patch('rationale', v)} />
      </Section>

      <Section title="Links" icon="Link2" hue="peach" collapsible prefKey={pref('links')} count={asRows(e.links).length}>
        <LinksEditor value={e.links} onChange={(v) => patch('links', v)} entityId={id} />
      </Section>

      <Section title="Connections" icon="Waypoints" hue="teal" collapsible prefKey={pref('connections')} count={connections}>
        <div className="stack">
          <Neighbourhood id={id} />
          <Backlinks id={id} />
        </div>
      </Section>

      <Section title="Web links" icon="Globe" hue="sand" collapsible prefKey={pref('urls')} defaultOpen={asRows(e.urls).length > 0} count={asRows(e.urls).length}>
        <UrlList value={e.urls} onChange={(v) => patch('urls', v)} />
      </Section>

      <Section title="Notes" icon="MessageSquare" hue="mint" collapsible prefKey={pref('notes')} count={openNotes}>
        <NotesThread value={e.notes} onChange={(v) => patch('notes', v)} />
      </Section>

      {extra.length > 0 && (
        <Section title="Other data" icon="FileText" collapsible defaultOpen={false} prefKey={pref('extra')} count={extra.length}>
          <p className="meta">Fields in the file that Plotbadger does not know. They are kept as they are.</p>
          <OtherData data={extra} />
        </Section>
      )}
    </>
  );
}

/** What the editor shows above the sheet, so the sheet does not repeat it. */
const IN_HEADER = ['name', 'status', 'branches', 'tags', 'flag', 'menu', 'review'];

function Editor({ e, headerExtra }: { e: Entity; headerExtra?: ReactNode }) {
  const { id, type } = e;
  const def = COLLECTION_BY_KEY[type];
  const flash = useFlash(id);
  const [root, setRoot] = useState<HTMLElement | null>(null);
  const [form, setForm] = useGlobalPref('editor.allFields', false);
  const hue = (type === 'branches' && (asString(e.color) as Hue)) || def?.hue || 'slate';

  /** Empty values remove the key so the files stay tidy. */
  const patch = useCallback((key: string, value: unknown): Promise<unknown> => patchEntity(id, { [key]: storedValue(value) }), [id]);

  return (
    <article className={cx('ed', flash && 'flash')} ref={setRoot} data-hue={hue}>
      <header className="ed-head">
        <div className="row gap-2">
          <Chip hue={hue} icon={def?.icon}>{def?.singular ?? type}</Chip>
          <button type="button" className="mono ed-id truncate" title="Copy id" onClick={() => { void copyWithToast(id, 'id'); }}><span className="truncate">{id}</span><Icon name="Copy" size="sm" /></button>
          <span className="spacer" />
          <AgentFlag id={id} size="md" />
          <Button size="sm" variant="ghost" className={cx('ed-form', form && 'is-on')} aria-pressed={form} onClick={() => setForm(!form)}>All fields</Button>
          <EntityActions id={id} size="md" inPanel />
          {headerExtra}
        </div>
        <MarkdownEditor singleLine value={e.name} onChange={(name) => (name.trim() ? patch('name', name.trim()) : undefined)} placeholder="Name" label="Name" className="head" />
        <div className="ed-marks">
          <StatusSelect status={e.status} onChange={(s) => { void patch('status', s).catch(() => undefined); }} />
          {type !== 'branches' && <span className="row gap-1"><Tooltip label="Which versions of the story this belongs to. None = every version."><Icon name="GitBranch" size="sm" className="faint" /></Tooltip><RefsField to={['branches']} value={e.branches} onChange={(v) => { void patch('branches', v).catch(() => undefined); }} placeholder="Every branch" /></span>}
          <span className="row gap-1"><Icon name="Tag" size="sm" className="faint" /><TagsEditor value={e.tags} onChange={(v) => patch('tags', v)} /></span>
        </div>
      </header>

      <ReviewBanner id={id} />

      {form ? <><FieldNotes id={id} /><AllFields e={e} patch={patch} root={root} /></> : (
        <>
          <FieldNotes id={id} keys={IN_HEADER} />
          <EntitySheet id={id} omit={IN_HEADER} />
          <Neighbourhood id={id} />
        </>
      )}

      <Section title="History" icon="History" collapsible defaultOpen={false} prefKey={`${type}.history`}>
        <HistoryPanel id={id} />
      </Section>

      <footer className="meta ed-foot">
        {!!e.createdAt && <span title={fullDate(e.createdAt)}>Created {timeAgo(e.createdAt)} by {actorLabel(e.createdBy)}</span>}
        {!!e.updatedAt && <span title={fullDate(e.updatedAt)}>Edited {timeAgo(e.updatedAt)} by {actorLabel(e.updatedBy)}</span>}
      </footer>
    </article>
  );
}
