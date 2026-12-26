// The full editor for one entity, generated from the schema. Hosted by the detail drawer; can be
// embedded in any view: <EntityEditor id={id} />.

import { lazy, memo, Suspense, useCallback, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Entity, Hue } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY } from '../../shared/schema.ts';
import type { FieldDef } from '../../shared/schema.ts';
import { inBranch } from '../../shared/graph.ts';
import { acceptReview, createEntity, deleteEntity, patchEntity, revertReview, useEntity, useIndex, useBadger } from '../lib/store.ts';
import { useGlobalPref } from '../lib/prefs.ts';
import { closeEntity, openEntity } from '../lib/router.ts';
import { actorLabel, asRows, asString, asStrings, copyText, cx, fullDate, isEmpty, timeAgo } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { EmptyState, ErrorBoundary } from '../ui/Feedback.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Section } from '../ui/Layout.tsx';
import { confirm } from '../ui/Modal.tsx';
import { Menu, Popover } from '../ui/Popover.tsx';
import { Tooltip } from '../ui/Tooltip.tsx';
import { toast } from '../lib/toast.ts';
import { visibleBeats } from '../story/appearances.ts';
import { StorySpine } from '../story/StorySpine.tsx';
import { AgentFlag } from '../views/review/AskAgent.tsx';
import { StatusSelect, useFlash } from './EntityChip.tsx';
import { EntityPickerPanel, RefsField } from './EntityPicker.tsx';
import { EntitySheet } from './EntitySheet.tsx';
import { FieldEditor, TagsEditor } from './FieldEditor.tsx';
import { fieldLabel } from './fieldText.ts';
import { EntityDiff, HistoryPanel } from './HistoryPanel.tsx';
import { ImageStrip } from './ImageStrip.tsx';
import { Backlinks, LinksEditor, UrlList } from './Links.tsx';
import { MarkdownEditor } from './MarkdownEditor.tsx';
import { mergeDialog } from './merge.tsx';
import { NotesThread } from './NotesThread.tsx';
import { RationaleEditor } from './RationaleEditor.tsx';
import { connectionGroups, countConnections } from './relations.ts';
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

/** Fields the app manages itself; not in the schema but not "unknown" either. */
const INTERNAL_KEYS = new Set(['pos']);

/** Absolute path of an entity's file, in the style of the machine it lives on. */
export function entityFilePath(e: Pick<Entity, 'id' | 'type'>): string {
  const dir = useBadger.getState().projectDir.replace(/[\\/]+$/, '');
  const sep = dir.includes('\\') ? '\\' : '/';
  return [dir, e.type, `${e.id}.json`].join(sep);
}

/** A line that tells an agent exactly which entry is meant. */
export function agentReference(e: Entity): string {
  return `${COLLECTION_BY_KEY[e.type]?.singular ?? e.type} "${asString(e.name)}" (id: ${e.id}, file: ${entityFilePath(e)})`;
}

async function copy(text: string, what: string) {
  const ok = await copyText(text);
  toast(ok ? `Copied ${what}` : 'Could not reach the clipboard', { tone: ok ? 'ok' : 'error', detail: ok && text.length < 120 ? text : undefined, key: 'copy' });
}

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

/** What an agent changed since you last looked, with Accept and Revert. Renders nothing when reviewed. */
export function ReviewBanner({ id }: { id: string }) {
  const mark = useBadger((s) => s.review[id]);
  const entity = useEntity(id);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!mark) return null;
  const type = entity?.type ?? mark.baseline?.type;
  const fields = asStrings(mark.fields);
  const what = mark.kind === 'updated' ? `changed ${fields.map((f) => fieldLabel(type, f)).join(', ') || 'this entry'}` : mark.kind === 'created' ? 'created this entry' : 'deleted this entry';
  const revert = async () => {
    const yes = await confirm({
      title: mark.kind === 'created' ? 'Remove this new entry?' : 'Undo the agent\'s changes?',
      message: mark.kind === 'created' ? 'It will be moved to the trash.' : 'The entry goes back to how it was before the first unreviewed change. Edits you made since then are undone too.',
      confirmLabel: mark.kind === 'created' ? 'Remove' : 'Undo changes', danger: true,
    });
    if (!yes) return;
    setBusy(true);
    await revertReview(id).catch(() => undefined);
    setBusy(false);
  };
  return (
    <div className="ed-review" data-hue="butter" role="status">
      <div className="row wrap gap-2">
        <Icon name="Bot" />
        <span className="ed-review-text"><span className="strong">{actorLabel(mark.by)}</span> {what} <span className="meta" title={fullDate(mark.at)}>{timeAgo(mark.at)}</span></span>
        <span className="row gap-1">
          {mark.kind === 'updated' && <Button size="sm" variant="ghost" onClick={() => setOpen(!open)} aria-expanded={open}>{open ? 'Hide changes' : 'Show changes'}</Button>}
          <Button size="sm" icon="Undo2" busy={busy} onClick={() => { void revert(); }}>Revert</Button>
          <Button size="sm" hue="mint" icon="Check" onClick={() => { void acceptReview([id]).catch(() => undefined); }}>Accept</Button>
        </span>
      </div>
      {open && entity && <EntityDiff before={mark.baseline} after={entity} fields={fields} />}
    </div>
  );
}

function groupFields(fields: FieldDef[]): [string, FieldDef[]][] {
  const groups = new Map<string, FieldDef[]>();
  for (const f of fields) {
    const g = f.group ?? 'Details';
    groups.set(g, [...(groups.get(g) ?? []), f]);
  }
  return [...groups];
}

async function copyForAi(id: string) {
  try {
    const { exportEntryToClipboard } = await import('../views/export/quickExport.ts');
    await exportEntryToClipboard(id);
  } catch {
    toast('Could not copy this entry', { tone: 'error', key: 'copy' });
  }
}

function ActionsMenu({ e }: { e: Entity }) {
  const def = COLLECTION_BY_KEY[e.type];
  const alone = useBadger((s) => (s.index.byType[e.type]?.length ?? 0) < 2);
  const button = useRef<HTMLButtonElement | null>(null);
  const [picking, setPicking] = useState(false);
  const closePicker = useCallback(() => setPicking(false), []);
  const itself = useMemo(() => [e.id], [e.id]);
  const duplicate = async () => {
    const { id: _id, createdAt: _ca, createdBy: _cb, updatedAt: _ua, updatedBy: _ub, notes: _n, pos: _p, ...rest } = e;
    const made = await createEntity(e.type, { ...rest, name: `${asString(e.name)} (copy)` }).catch(() => null);
    if (made) openEntity(made.id);
  };
  const remove = async () => {
    const used = useBadger.getState().index.in.get(e.id)?.length ?? 0;
    const yes = await confirm({
      title: `Delete "${asString(e.name) || e.id}"?`,
      message: `The file is moved to the project's trash folder.${used ? ` ${used} connection${used === 1 ? '' : 's'} from other entries will be left pointing at nothing.` : ''} To keep it for reference instead, set its status to Cut.`,
      confirmLabel: 'Delete', danger: true,
    });
    if (yes) await deleteEntity(e.id).catch(() => undefined);
  };
  return (
    <>
      <Menu
        label="Entry actions" placement="bottom-end" width="16rem"
        trigger={(p) => <IconButton icon="Ellipsis" label="More actions" {...p} onClick={(ev) => { button.current = ev.currentTarget; setPicking(false); p.onClick(); }} />}
        items={[
          { label: 'Copy for AI', icon: 'Copy', onSelect: () => { void copyForAi(e.id); } },
          { label: 'Copy agent prompt reference', icon: 'Bot', onSelect: () => { void copy(agentReference(e), 'reference'); } },
          { label: 'Copy id', icon: 'Hash', onSelect: () => { void copy(e.id, 'id'); } },
          { label: 'Copy file path', icon: 'FileText', onSelect: () => { void copy(entityFilePath(e), 'file path'); } },
          'divider',
          { label: 'Duplicate', icon: 'CopyPlus', onSelect: () => { void duplicate(); } },
          { label: 'Merge with…', icon: 'GitMerge', disabled: alone, onSelect: () => setPicking(true) },
          { label: `Delete ${def?.singular.toLowerCase() ?? 'entry'}`, icon: 'Trash2', danger: true, onSelect: () => { void remove(); } },
        ]}
      />
      <Popover open={picking} onClose={closePicker} anchor={button.current} placement="bottom-end" width="22rem" label="Choose an entry">
        <EntityPickerPanel
          to={[e.type]} value={[]} exclude={itself} allowCreate={false} placeholder={`Search ${def?.plural.toLowerCase() ?? 'entries'}`}
          onChange={([id]) => { if (id) void mergeDialog([e.id, id]); }} onClose={closePicker}
        />
      </Popover>
    </>
  );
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
  const extra = useMemo(() => {
    const known = new Set<string>([...BASE_KEYS, ...(def?.fields ?? []).map((f) => f.key)]);
    return Object.entries(e).filter(([k, v]) => !known.has(k) && !INTERNAL_KEYS.has(k) && !isEmpty(v));
  }, [e, def]);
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
          <dl className="ed-extra">{extra.map(([k, v]) => <div key={k}><dt className="label">{k}</dt><dd className="mono">{typeof v === 'string' ? v : JSON.stringify(v, null, 2)}</dd></div>)}</dl>
        </Section>
      )}
    </>
  );
}

/** What the editor's own header shows, so the sheet below it does not repeat it. */
const IN_HEADER = ['name', 'status', 'branches', 'tags', 'flag'];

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
          <button type="button" className="mono ed-id truncate" title="Copy id" onClick={() => { void copy(id, 'id'); }}><span className="truncate">{id}</span><Icon name="Copy" size="sm" /></button>
          <span className="spacer" />
          <AgentFlag id={id} size="md" />
          <Button size="sm" variant="ghost" className={cx('ed-form', form && 'is-on')} aria-pressed={form} onClick={() => setForm(!form)}>All fields</Button>
          <ActionsMenu e={e} />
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

      {form ? <AllFields e={e} patch={patch} root={root} /> : (
        <>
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
