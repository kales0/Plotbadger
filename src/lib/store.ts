// The client store (docs/SPEC.md §7.2). Server state arrives as one snapshot plus a live event stream.
//
// Two layers per entity: `base` is what the server last told us, `pending` are local patches that have
// not been confirmed yet. What the UI sees is base + pending, so a slow save, an agent editing another
// field and a failed request all resolve without flicker or lost edits.

import { useMemo } from 'react';
import { create } from 'zustand';
import type {
  ActivityEntry, AgentPresence, CollectionKey, Entity, HistoryEntry, LoadProblem, BadgerState, Project, ProjectInfo, ReviewMark,
  ServerEvent, SnapshotInfo,
} from '../../shared/types.ts';
import type { MergeAnswer } from '../../shared/merge.ts';
import { COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { buildIndex, inBranch } from '../../shared/graph.ts';
import type { BadgerIndex } from '../../shared/graph.ts';
import { api, ApiError } from './api.ts';
import { flushDrafts } from './drafts.ts';
import { getPref, setPref } from './prefs.ts';
import { repairEntity } from './repair.ts';
import { closeEntity, getRoute, goToProject, openEntity, setQuery } from './router.ts';
import { toast } from './toast.ts';
import { actorLabel, asString, errorText, isAgent, sameJson } from './util.ts';

export interface BadgerStore {
  ready: boolean;
  connected: boolean;
  slug: string;
  projects: ProjectInfo[];
  project: Project;
  projectDir: string;
  entities: Record<string, Entity>;
  index: BadgerIndex;
  review: Record<string, ReviewMark>;
  problems: LoadProblem[];
  activity: ActivityEntry[];
  /** The agents at work on the open project, as the server sees them (shell/AgentPresence.tsx). */
  presence: AgentPresence[];
  activeBranch: string | null;
  flashes: Record<string, number>;
  /** True once the project list has been fetched at least once. */
  projectsLoaded: boolean;
  /** Why the current project cannot be shown, if it cannot. Retried automatically. */
  loadError: string | null;
}

const EMPTY_PROJECT: Project = { title: '' };
const ACTIVITY_CAP = 300;

export const useBadger = create<BadgerStore>(() => ({
  ready: false,
  connected: false,
  slug: '',
  projects: [],
  project: EMPTY_PROJECT,
  projectDir: '',
  entities: {},
  index: buildIndex([]),
  review: {},
  problems: [],
  activity: [],
  presence: [],
  activeBranch: null,
  flashes: {},
  projectsLoaded: false,
  loadError: null,
}));

const get = useBadger.getState;
const set = useBadger.setState;

// ───────────────────────── base + pending layers ─────────────────────────

type Patch = Record<string, unknown>;

const base = new Map<string, Entity>();
const pending = new Map<string, Patch[]>();
const hidden = new Set<string>();                    // deletes in flight
const queues = new Map<string, Promise<unknown>>();  // one request at a time per entity
let baseProject: Project = EMPTY_PROJECT;
let pendingProject: Patch[] = [];
/** Bumped when the project changes; answers to requests from an older session are ignored. */
let session = 0;

function applyPatch<T extends object>(target: T, patch: Patch): T {
  const next = { ...target } as Record<string, unknown>;
  for (const [k, v] of Object.entries(patch)) {
    if (v === null || v === undefined) delete next[k];
    else next[k] = v;
  }
  return next as T;
}

function viewOf(id: string): Entity | undefined {
  const e = base.get(id);
  if (!e || hidden.has(id)) return undefined;
  return (pending.get(id) ?? []).reduce<Entity>((acc, patch) => applyPatch(acc, patch), e);
}

/** Recompute what the UI sees for these ids and rebuild the index once. */
function refresh(ids: Iterable<string>, extra: Partial<BadgerStore> = {}): void {
  const entities = { ...get().entities };
  let changed = false;
  for (const id of ids) {
    const next = viewOf(id);
    if (next === entities[id]) continue;
    if (next && entities[id] && sameJson(next, entities[id])) continue;
    changed = true;
    if (next) entities[id] = next;
    else delete entities[id];
  }
  set(changed ? { entities, index: buildIndex(Object.values(entities)), ...extra } : extra);
}

/** Accept the answer to a request unless a newer copy already arrived through the event stream. */
function setBase(e: Entity): void {
  const cur = base.get(e.id);
  if (cur?.updatedAt && e.updatedAt && e.updatedAt < cur.updatedAt) return;
  base.set(e.id, repairEntity(e));
}

function enqueue<T>(key: string, job: () => Promise<T>): Promise<T> {
  const run = (queues.get(key) ?? Promise.resolve()).then(job, job);
  const settled = run.catch(() => undefined);
  queues.set(key, settled);
  void settled.then(() => { if (queues.get(key) === settled) queues.delete(key); });
  return run;
}

/** Report a failed action to the user, then rethrow so the caller can react too. */
function fail(what: string, e: unknown): never {
  toast(what, { tone: 'error', detail: errorText(e), key: what });
  throw e;
}

// ───────────────────────── reading ─────────────────────────

export function useEntity(id: string | undefined): Entity | undefined {
  return useBadger((s) => (id ? s.entities[id] : undefined));
}

export function useIndex(): BadgerIndex {
  return useBadger((s) => s.index);
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export const byName = (a: Entity, b: Entity): number => collator.compare(asString(a.name), asString(b.name));

/** All entries of a collection visible in the active branch, sorted by name. */
export function useCollection(type: CollectionKey, opts?: { allBranches?: boolean }): Entity[] {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const branch = opts?.allBranches ? null : activeBranch;
  return useMemo(
    () => (index.byType[type] ?? []).filter((e) => inBranch(e, branch, index)).sort(byName),
    [index, type, branch],
  );
}

export function isVisible(e: Entity): boolean {
  const s = get();
  return inBranch(e, s.activeBranch, s.index);
}

export function mediaUrl(src: string, slug = get().slug || getRoute().slug): string {
  if (!src) return '';
  if (/^(https?:|data:|blob:)/i.test(src)) return src;
  const file = src.replace(/\\/g, '/').replace(/^\/?(media\/)?/, '');
  return `/media/${encodeURIComponent(slug)}/${file.split('/').map(encodeURIComponent).join('/')}`;
}

// ───────────────────────── writing ─────────────────────────

export async function createEntity(type: CollectionKey, fields: Partial<Entity> = {}): Promise<Entity> {
  const { slug } = get();
  const mine = session;
  const name = asString(fields.name).trim() || `Untitled ${COLLECTION_BY_KEY[type].singular.toLowerCase()}`;
  try {
    const e = await api.createEntity(slug, { ...fields, type, name });
    if (mine === session) { drain(); hidden.delete(e.id); setBase(e); refresh([e.id]); }
    return e;
  } catch (err) {
    return fail(`Could not create the ${COLLECTION_BY_KEY[type].singular.toLowerCase()}`, err);
  }
}

export async function patchEntity(id: string, patch: Patch): Promise<Entity> {
  const { slug } = get();
  const mine = session;
  const clean: Patch = {};
  for (const [k, v] of Object.entries(patch)) if (k !== 'id' && k !== 'type') clean[k] = v ?? null;
  pending.set(id, [...(pending.get(id) ?? []), clean]);
  refresh([id]);
  const settle = () => {
    const rest = (pending.get(id) ?? []).filter((x) => x !== clean);
    if (rest.length) pending.set(id, rest);
    else pending.delete(id);
  };
  try {
    const e = await enqueue(id, () => api.patchEntity(slug, id, clean));
    // Events already received are older than this answer, so they go first.
    if (mine === session) { drain(); settle(); setBase(e); refresh([id]); }
    return e;
  } catch (err) {
    if (mine === session) { settle(); refresh([id]); }
    return fail(`Could not save "${asString(base.get(id)?.name) || id}"`, err);
  }
}

export async function deleteEntity(id: string): Promise<void> {
  const { slug } = get();
  const mine = session;
  const copy = viewOf(id);
  hidden.add(id);
  refresh([id]);
  if (getRoute().sel === id) closeEntity();
  try {
    await enqueue(id, () => api.deleteEntity(slug, id));
    if (mine !== session) return;
    base.delete(id);
    hidden.delete(id);
    pending.delete(id);
    if (copy) {
      toast(`Deleted "${asString(copy.name) || id}"`, {
        icon: 'Trash2',
        duration: 8000,
        action: { label: 'Undo', run: () => { void createEntity(copy.type, copy).catch(() => undefined); } },
      });
    }
  } catch (err) {
    if (mine === session) { hidden.delete(id); refresh([id]); }
    fail('Could not delete the entry', err);
  }
}

/** Saves what is being typed and waits for it, so that an action on several entries starts from what is on screen. */
async function settleWrites(): Promise<void> {
  flushDrafts();
  await Promise.allSettled([...queues.values()]);
}

function takeMerge({ entities, gone, project }: MergeAnswer): void {
  drain();
  for (const id of gone) { base.delete(id); pending.delete(id); hidden.delete(id); }
  for (const e of entities) setBase(e);
  if (project) setProjectBase(project);
  refresh([...gone, ...entities.map((e) => e.id)]);
}

/** Folds `goes` into `stays` and shows an Undo toast. `ask`: leave a request to review what may not agree. */
export async function mergeEntities(stays: string, goes: string[], ask: boolean): Promise<void> {
  const { slug, activeBranch } = get();
  const mine = session;
  try {
    await settleWrites();
    if (mine !== session) return;
    const answer = await api.merge(slug, stays, goes, ask);
    if (mine !== session) return;
    if (goes.includes(getRoute().sel ?? '')) setQuery({ sel: stays });
    takeMerge(answer);
    if (activeBranch && goes.includes(activeBranch)) setActiveBranch(stays);
    toast(`Merged into "${asString(base.get(stays)?.name) || stays}"`, {
      icon: 'GitMerge',
      duration: 12_000,
      action: { label: 'Undo', run: () => { void undoMerge(slug, mine, answer.undo ?? '').catch(() => undefined); } },
    });
  } catch (err) {
    fail('Could not merge the entries', err);
  }
}

async function undoMerge(slug: string, mine: number, undo: string): Promise<void> {
  try {
    if (mine === session) await settleWrites();
    const answer = await api.undoMerge(slug, undo);
    if (mine === session) takeMerge(answer);
  } catch (err) {
    fail('Could not undo the merge', err);
  }
}

const viewProject = (): Project => pendingProject.reduce<Project>((acc, patch) => applyPatch(acc, patch), baseProject);

export async function patchProject(patch: Patch): Promise<Project> {
  const { slug } = get();
  const mine = session;
  const clean = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v ?? null]));
  pendingProject = [...pendingProject, clean];
  set({ project: viewProject() });
  const settle = () => { pendingProject = pendingProject.filter((x) => x !== clean); };
  try {
    const project = await enqueue('project.json', () => api.patchProject(slug, clean));
    if (mine === session) { settle(); setProjectBase(project); }
    return project;
  } catch (err) {
    if (mine === session) { settle(); set({ project: viewProject() }); }
    return fail('Could not save the project', err);
  }
}

function setProjectBase(project: Project): void {
  baseProject = project;
  const { slug, projects } = get();
  set({
    project: viewProject(),
    projects: projects.map((x) => (x.slug === slug ? { ...x, title: project.title, tagline: project.tagline } : x)),
  });
}

export async function uploadMedia(file: Blob, filename: string): Promise<string> {
  try {
    return (await api.uploadMedia(get().slug, file, filename)).src;
  } catch (err) {
    return fail(`Could not add "${filename}"`, err);
  }
}

// ───────────────────────── branches, review, history, snapshots, exports ─────────────────────────

export function setActiveBranch(id: string | null): void {
  set({ activeBranch: id });
  setPref('activeBranch', id, get().slug);
}

export async function acceptReview(ids: string[] | 'all'): Promise<void> {
  const before = get().review;
  set({ review: ids === 'all' ? {} : Object.fromEntries(Object.entries(before).filter(([id]) => !ids.includes(id))) });
  try {
    await api.acceptReview(get().slug, ids);
  } catch (err) {
    set({ review: before });
    fail('Could not accept the changes', err);
  }
}

export async function revertReview(id: string): Promise<void> {
  try {
    await api.revertReview(get().slug, id);
  } catch (err) {
    fail('Could not revert the change', err);
  }
}

export function fetchHistory(id: string): Promise<HistoryEntry[]> {
  return api.history(get().slug, id);
}

export async function restoreHistory(id: string, entryId: string): Promise<void> {
  try {
    // The result arrives through the event stream: restoring a "created" entry deletes it, so the
    // answer is not always an entity.
    await enqueue(id, () => api.restoreHistory(get().slug, id, entryId));
  } catch (err) {
    fail('Could not restore that version', err);
  }
}

export function fetchActivity(limit = 200): Promise<ActivityEntry[]> {
  return api.activity(get().slug, limit);
}

export function listSnapshots(): Promise<SnapshotInfo[]> {
  return api.snapshots(get().slug);
}

export async function createSnapshot(label?: string): Promise<SnapshotInfo> {
  try {
    return await api.createSnapshot(get().slug, label);
  } catch (err) {
    return fail('Could not make a snapshot', err);
  }
}

export async function saveExport(filename: string, content: string): Promise<string> {
  try {
    return (await api.saveExport(get().slug, filename, content)).path;
  } catch (err) {
    return fail('Could not save the export', err);
  }
}

// ───────────────────────── projects ─────────────────────────

/** Fetch the project list. Resolves false when the server cannot be reached. */
export async function loadProjects(): Promise<boolean> {
  try {
    const projects = await api.projects();
    set({ projects: Array.isArray(projects) ? projects : [], projectsLoaded: true, loadError: null });
    return true;
  } catch (err) {
    set({ loadError: errorText(err) });
    return false;
  }
}

export function switchProject(slug: string): void {
  if (slug === getRoute().slug) return;
  flushDrafts();
  goToProject(slug);
}

export async function createProject(title: string): Promise<ProjectInfo> {
  try {
    const info = await api.createProject(title);
    set((s) => ({ projects: [...s.projects.filter((x) => x.slug !== info.slug), info] }));
    return info;
  } catch (err) {
    return fail('Could not create the project', err);
  }
}

/** The project to show when the URL does not name one. */
export function defaultSlug(): string {
  const { projects } = get();
  let last: string | null = null;
  try { last = localStorage.getItem('badger.lastProject'); } catch { /* storage disabled */ }
  return projects.find((x) => x.slug === last)?.slug ?? projects[0]?.slug ?? '';
}

/** Load a project and follow its live changes. Called by App whenever the slug in the URL changes. */
export function openProject(slug: string): void {
  session++;
  base.clear();
  pending.clear();
  hidden.clear();
  queues.clear();
  baseProject = EMPTY_PROJECT;
  pendingProject = [];
  set({
    ready: false, connected: false, slug, project: EMPTY_PROJECT, projectDir: '', entities: {}, index: buildIndex([]),
    review: {}, problems: [], activity: [], presence: [], flashes: {}, loadError: null,
    activeBranch: getPref<string | null>('activeBranch', null, slug),
  });
  try { localStorage.setItem('badger.lastProject', slug); } catch { /* storage disabled */ }
  connect(slug, session);
}

// ───────────────────────── live connection ─────────────────────────

let stream: EventSource | undefined;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let retryDelay = 1000;
/** Events that arrive while a snapshot is loading are applied after it. */
let loading = false;
let queue: ServerEvent[] = [];
let queueTimer: ReturnType<typeof setTimeout> | undefined;

function connect(slug: string, mine: number): void {
  stream?.close();
  clearTimeout(retryTimer);
  clearTimeout(queueTimer);
  queueTimer = undefined;
  queue = [];
  const es = new EventSource(api.eventsUrl(slug));
  stream = es;
  // A full refetch on every (re)connect: anything may have changed while we were away.
  es.onopen = () => { retryDelay = 1000; void loadState(slug, mine); };
  es.onmessage = (m) => {
    if (mine !== session) return;
    let event: ServerEvent;
    try { event = JSON.parse(m.data) as ServerEvent; } catch { return; }
    receive(event);
  };
  es.onerror = () => {
    if (mine !== session || stream !== es) return;
    set({ connected: false, ...(get().ready ? {} : { loadError: 'The Plotbadger server is not reachable.' }) });
    es.close();
    retryLater(slug, mine);
  };
}

function retryLater(slug: string, mine: number): void {
  clearTimeout(retryTimer);
  retryTimer = setTimeout(() => { if (mine === session) connect(slug, mine); }, retryDelay);
  retryDelay = Math.min(retryDelay * 1.6, 8000);
}

async function loadState(slug: string, mine: number): Promise<void> {
  loading = true;
  try {
    const state = await api.state(slug);
    if (mine !== session) return;
    applyState(state);
    loading = false;
    drain();
    const activity = await api.activity(slug, ACTIVITY_CAP).catch(() => [] as ActivityEntry[]);
    if (mine === session && activity.length) set((s) => ({ activity: mergeActivity(s.activity, activity) }));
  } catch (err) {
    if (mine !== session) return;
    loading = false;
    set({ connected: false, ...(get().ready ? {} : { loadError: errorText(err) }) });
    if (err instanceof ApiError && err.status === 404) void loadProjects();
    stream?.close();
    retryLater(slug, mine);
  }
}

function applyState(state: BadgerState): void {
  const incoming = Array.isArray(state.entities) ? state.entities : [];
  base.clear();
  for (const e of incoming) if (e?.id && COLLECTION_BY_KEY[e.type]) base.set(e.id, repairEntity(e));
  // Keep the object identity of unchanged entries so memoised cards do not re-render on reconnect.
  const before = get().entities;
  const entities: Record<string, Entity> = {};
  for (const id of base.keys()) {
    const next = viewOf(id);
    if (next) entities[id] = before[id] && sameJson(before[id], next) ? before[id] : next;
  }
  baseProject = state.project ?? EMPTY_PROJECT;
  const { activeBranch } = get();
  set({
    ready: true,
    connected: true,
    loadError: null,
    project: viewProject(),
    projectDir: state.projectDir ?? '',
    entities,
    index: buildIndex(Object.values(entities)),
    review: state.review ?? {},
    problems: state.problems ?? [],
    presence: Array.isArray(state.presence) ? state.presence : [],
    // A remembered branch may have been deleted since.
    activeBranch: activeBranch && entities[activeBranch] ? activeBranch : null,
  });
}

function mergeActivity(newer: ActivityEntry[], older: ActivityEntry[]): ActivityEntry[] {
  const seen = new Set<string>();
  return [...newer, ...older]
    .filter((a) => a?.entryId && !seen.has(a.entryId) && seen.add(a.entryId))
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .slice(0, ACTIVITY_CAP);
}

function receive(event: ServerEvent): void {
  if (event.type === 'hello') return;
  if (event.type === 'reload') { void reloadApp(); return; }
  queue.push(event);
  // An agent often writes many files at once: apply them together so the index is rebuilt once.
  if (!loading && !queueTimer) queueTimer = setTimeout(drain, 40);
}

function drain(): void {
  clearTimeout(queueTimer);
  queueTimer = undefined;
  if (loading || queue.length === 0) return;
  const events = queue;
  queue = [];

  const touched = new Set<string>();
  const extra: Partial<BadgerStore> = {};
  const remote = new Map<string, RemoteChange>();
  let flashes: Record<string, number> | undefined;
  let entries: ActivityEntry[] = [];

  for (const ev of events) {
    if (ev.type === 'entity') {
      const id = ev.op === 'upsert' ? ev.entity.id : ev.id;
      const prev = base.get(id);
      touched.add(id);
      // Events are always taken as they come: an agent editing a file by hand may leave an old updatedAt.
      if (ev.op === 'upsert') { base.set(id, repairEntity(ev.entity)); hidden.delete(id); }
      else { base.delete(id); pending.delete(id); hidden.delete(id); }
      if (isAgent(ev.by)) {
        const op = ev.op === 'delete' ? 'deleted' : !prev || remote.get(id)?.op === 'created' ? 'created' : 'updated';
        remote.set(id, { id, by: ev.by, op, entity: ev.op === 'upsert' ? ev.entity : prev });
        if (ev.op === 'upsert') (flashes ??= { ...get().flashes })[id] = Date.now();
      }
    } else if (ev.type === 'project') {
      setProjectBase(ev.project);
      if (isAgent(ev.by)) toast(`${actorLabel(ev.by)} updated the project page`, { tone: 'agent', key: 'project' });
    } else if (ev.type === 'review') extra.review = ev.review ?? {};
    else if (ev.type === 'problems') extra.problems = ev.problems ?? [];
    else if (ev.type === 'presence') extra.presence = Array.isArray(ev.agents) ? ev.agents : [];
    else if (ev.type === 'activity') entries = [ev.entry, ...entries];
  }

  if (flashes) extra.flashes = flashes;
  if (entries.length) extra.activity = mergeActivity(entries, get().activity);
  const { activeBranch } = get();
  if (activeBranch && touched.has(activeBranch) && !base.has(activeBranch)) extra.activeBranch = null;
  refresh(touched, extra);
  if (remote.size) announce([...remote.values()]);
}

interface RemoteChange { id: string; by: string; op: 'created' | 'updated' | 'deleted'; entity?: Entity }

const recent = new Map<string, { ids: Set<string>; until: number }>();
const TOAST_MS = 5000;

/** One toast per agent; while it is on screen further changes add to its count. */
function announce(changes: RemoteChange[]): void {
  const byActor = new Map<string, RemoteChange[]>();
  for (const c of changes) byActor.set(c.by, [...(byActor.get(c.by) ?? []), c]);
  for (const [by, list] of byActor) {
    const live = recent.get(by);
    const ids = live && live.until > Date.now() ? live.ids : new Set<string>();
    for (const c of list) ids.add(c.id);
    recent.set(by, { ids, until: Date.now() + TOAST_MS });
    const last = list[list.length - 1];
    const def = last.entity ? COLLECTION_BY_KEY[last.entity.type] : undefined;
    const label = `${def ? `${def.singular} · ` : ''}${asString(last.entity?.name) || last.id}`;
    const many = ids.size > 1;
    toast(many ? `${actorLabel(by)} changed ${ids.size} entries` : `${actorLabel(by)} ${last.op} ${label}`, {
      tone: 'agent',
      hue: def?.hue,
      icon: many ? undefined : def?.icon,
      detail: many ? `Latest: ${label}` : undefined,
      key: `agent:${by}`,
      duration: TOAST_MS,
      action: last.op === 'deleted' ? undefined : { label: 'Open full view', run: () => openEntity(last.id) },
    });
  }
}

/** The app itself was rebuilt. Save what is being typed first, then load the new version. */
async function reloadApp(): Promise<void> {
  flushDrafts();
  await Promise.race([Promise.allSettled([...queues.values()]), new Promise((r) => setTimeout(r, 2000))]);
  location.reload();
}
