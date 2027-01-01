// One planning project on disk, held in memory. Used by the HTTP server (watching) and the CLI (not watching).
//
// Several processes may work on the same folder: the server, CLI calls, and agents or editors writing
// entity files directly. The rules that keep them consistent:
//   - Every change runs inside transact(): a lock file makes the server and CLI take turns.
//   - .badger/state.json holds id -> hash of the content that was last *recorded* (history + activity + review).
//     When a file differs from it, someone edited the file directly, and whoever notices first records it.
//     When a file equals it but differs from memory, another process already recorded it: update memory only.
//   - Files edited from outside are never rewritten. A write first takes in whatever is on disk.

import fs from 'node:fs';
import path from 'node:path';
import type {
  ActivityEntry, CollectionKey, Entity, HistoryEntry, LoadProblem, BadgerState, Project, ReviewMark, ServerEvent, SnapshotInfo,
} from '../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS, ID_PATTERN, collectionOfId, isCodeId, makeCodeId, makeId } from '../shared/schema.ts';
import { mergeRefusal, planMerge } from '../shared/merge.ts';
import type { MergeAnswer, MergePlan } from '../shared/merge.ts';
import { cleanTask, isEmptyValue, isRecord, normalizeEntity, validateEntity, validateProject } from '../shared/validate.ts';
import { changedFields, orderEntityKeys, orderProjectKeys, readEntityFile, readProjectFile } from './entityFile.ts';
import {
  BadgerError, appendLine, contentHash, fileStamp, listDir, newEntryId, readTextFile, retryTransient, sleepSync, stableStringify, toJson, withFileLock, writeFileAtomic,
} from './fsutil.ts';
import { autoSnapshotDue, createSnapshot, listSnapshots } from './snapshots.ts';
import { writeProjectGuide } from './projectGuide.ts';

export type Patch = Record<string, unknown>;

export interface WriteOptions {
  /** Refuse, with an UnreadChangeError, to replace what the author changed since this agent last read it. */
  guard?: boolean;
}

export interface MergeOptions extends WriteOptions {
  /** Work everything out and write nothing. */
  dryRun?: boolean;
  /** Leave a request to review the parts that may not agree, if there are any (default true). */
  request?: boolean;
}

/** What a merge did, or with `dryRun` would do. */
export interface MergeResult extends MergeAnswer { plan: MergePlan; request: Entity | null }

/** An agent was about to replace something the author changed and the agent has not read. Nothing was saved. */
export class UnreadChangeError extends BadgerError {
  readonly id: string;
  readonly op: 'update' | 'delete' | 'merge';
  readonly fields: UnreadField[];
  /** The other entries of a merge that the same is true of. */
  readonly others: UnreadEntry[];
  constructor(id: string, op: 'update' | 'delete' | 'merge', fields: UnreadField[], others: UnreadEntry[] = []) {
    super(409, `The author changed ${[{ id, fields }, ...others].map((x) => `${x.fields.map((f) => f.key).join(', ')} of ${x.id}`).join(' and ')} and this agent has not read it since`);
    this.id = id;
    this.op = op;
    this.fields = fields;
    this.others = others;
  }
}
export interface UnreadEntry { id: string; fields: UnreadField[] }
/** `at`: when the author changed it. `wasRead`: the agent had read an earlier version. */
export interface UnreadField { key: string; at: string; value: unknown; wasRead: boolean }

/** .badger/reads.json: per agent, when it last read an entry ("<id>") or was shown one field of it ("<id>.<field>"). */
type Reads = Record<string, Record<string, string>>;
type Listener = (event: ServerEvent) => void;

/** One entry to write as part of a larger change. No entity: it goes to the trash. */
interface Write { id: string; op: ActivityEntry['op']; entity: Entity | null }

/** What a merge changed, kept so that it can be undone. */
interface MergeRecord {
  entries: { id: string; before: Entity | null; after: Entity | null }[];
  project: { before: Project; after: Project } | null;
  /** The review marks the folded entries had. */
  marks: ReviewMark[];
}

const PROJECT_ID = 'project';
const DEBOUNCE_MS = 150;
/** Editors often truncate and then write. A file that looks broken or gone gets this long to settle. */
const SETTLE_MS = 200;
const IGNORED_FOLDERS = new Set(['media', 'exports']);
const RESCAN = '*';
/** Merges that can still be undone, newest kept. The app offers it for a few seconds. */
const MAX_MERGES = 20;
const MANAGED_KEYS = new Set(['createdAt', 'createdBy', 'updatedAt', 'updatedBy']);

export class ProjectStore {
  readonly dir: string;
  readonly slug: string;
  project: Project;

  private readonly badgerDir: string;
  private readonly entities = new Map<string, Entity>();
  private readonly hashes = new Map<string, string>();      // id -> hash of what is in memory
  private readonly problems = new Map<string, string>();    // file -> message
  private recorded: Record<string, string> = {};            // .badger/state.json
  private recordedDirty = false;
  private review: Record<string, ReviewMark> = {};          // .badger/review.json
  private reviewText = '';
  private reviewDirty = false;
  private activityOffset = 0;
  private readonly lastActor = new Map<string, string>();   // id -> who made the last change another process recorded

  private readonly merges = new Map<string, MergeRecord>(); // by the name given out for undoing it

  private loadedAt = '';                                    // when everything in memory was last read from disk in full
  private opening = true;
  private inTransaction = false;
  private queue: ServerEvent[] = [];
  private readonly listeners = new Set<Listener>();
  private heartbeatListener: (() => void) | undefined;
  private watcher: fs.FSWatcher | undefined;
  private readonly pending = new Map<string, { due: number; settled: boolean }>();
  private timer: NodeJS.Timeout | undefined;
  private snapshotTimer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(projectDir: string, opts: { watch: boolean }) {
    this.dir = path.resolve(projectDir);
    this.slug = path.basename(this.dir);
    this.badgerDir = path.join(this.dir, '.badger');
    this.project = { title: this.slug };
    if (opts.watch) this.startWatching(); // before the scan, so nothing falls between the two
    this.transact(() => {
      this.rescan();
      this.loadedAt = new Date().toISOString(); // still under the lock: a change recorded later is not in memory
    });
    this.opening = false;
    writeProjectGuide(this.dir); // CLAUDE.md, GUIDE.md, SCHEMA.md and AGENTS.md, so the folder explains itself to an agent
    this.autoSnapshot();
    if (opts.watch) this.snapshotTimer = setInterval(() => this.autoSnapshot(), 60 * 60 * 1000).unref();
  }

  close(): void {
    this.closed = true;
    this.watcher?.close();
    clearTimeout(this.timer);
    clearInterval(this.snapshotTimer);
    this.listeners.clear();
    this.heartbeatListener = undefined;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  /** Calls back when a command leaves a heartbeat in .badger/presence/ (server/presence.ts). Needs `watch`. */
  onHeartbeat(listener: () => void): void { this.heartbeatListener = listener; }

  /** Sends subscribers an event that is not about the project's files. */
  broadcast(event: ServerEvent): void {
    this.emit(event);
    if (!this.inTransaction) this.deliver();
  }

  // ───────────── reading ─────────────

  get(id: string): Entity | undefined { return this.entities.get(id); }
  list(): Entity[] { return [...this.entities.values()]; }
  reviewMarks(): Record<string, ReviewMark> { return this.review; }
  loadProblems(): LoadProblem[] { return [...this.problems].map(([file, message]) => ({ file, message })); }

  state(): BadgerState {
    return {
      slug: this.slug, project: this.project, entities: this.list(), review: this.review, problems: this.loadProblems(), projectDir: this.dir,
    };
  }

  /** Newest first. */
  activity(limit = 200): ActivityEntry[] {
    return readJsonLines<ActivityEntry>(this.activityFile()).reverse().slice(0, limit);
  }

  /** Newest first. The id "project" gives the history of project.json. */
  history(id: string, limit = 50): HistoryEntry[] {
    if (id !== PROJECT_ID && !ID_PATTERN.test(id)) throw new BadgerError(400, `Invalid id ${JSON.stringify(id)}`);
    return readJsonLines<HistoryEntry>(this.historyFile(id)).reverse().slice(0, limit);
  }

  /** Records that an agent was shown these entries as they were when the store was opened: in full, or only some fields. */
  markRead(actor: string, ids: string[], fields?: string[]): void {
    if (!isAgent(actor) || !ids.length) return;
    const keys = fields ? ids.flatMap((id) => fields.map((f) => `${id}.${f}`)) : ids;
    this.transact(() => this.saveReads(actor, keys, this.loadedAt));
  }

  // ───────────── writing ─────────────
  // `task` is what an agent says it is doing. It is recorded with the change; the user's changes never carry one.

  create(type: string, fields: Patch, actor: string, task?: string): Entity {
    if (!Object.hasOwn(COLLECTION_BY_KEY, type)) throw new BadgerError(400, `Unknown collection "${type}". Use one of: ${COLLECTION_KEYS.join(', ')}`);
    const collection = type as CollectionKey;
    if (typeof fields.name !== 'string' || !fields.name.trim()) throw new BadgerError(400, 'A new entry needs a "name"');
    const { id: wantedId, name } = fields as { id?: unknown; name: string };

    return this.transact(() => {
      let id: string;
      if (isEmptyValue(wantedId)) {
        id = this.freeId(collection, name);
      } else {
        id = this.checkedId(wantedId);
        if (collectionOfId(id)?.key !== collection) throw new BadgerError(400, `An id in "${type}" must start with "${COLLECTION_BY_KEY[collection].prefix}-"`);
        if (this.entities.has(id) || fs.existsSync(this.entityPath(collection, id))) throw new BadgerError(409, `"${id}" already exists`);
      }
      const now = new Date().toISOString();
      const content = applyPatch({} as Entity, { ...fields, id: undefined, type: undefined });
      return this.commit({ status: 'seed', ...content, id, type: collection, name: name.trim(), createdAt: now, createdBy: actor }, 'create', actor, task);
    });
  }

  /** Shallow merge; null or empty removes a key. Pass a function to compute the patch from the current entity. */
  update(id: string, patch: Patch | ((current: Entity) => Patch), actor: string, task?: string, opts: WriteOptions = {}): Entity {
    return this.transact(() => {
      const current = this.requireWritable(id);
      const changes = typeof patch === 'function' ? patch(current) : patch;
      if ('id' in changes && changes.id !== current.id) throw new BadgerError(400, 'The id of an entry cannot be changed');
      if ('type' in changes && changes.type !== current.type) throw new BadgerError(400, 'The type of an entry cannot be changed');
      const next = applyPatch(current, changes);
      if (changedFields(current, next).length === 0) return current;
      if (opts.guard) this.refuseUnread(current, next, actor);
      return this.commit(next, 'update', actor, task);
    });
  }

  remove(id: string, actor: string, task?: string, opts: WriteOptions = {}): void {
    this.transact(() => {
      const type = this.typeOf(id);
      this.takeIn(type, id);
      const before = this.entities.get(id) ?? null;
      const file = this.entityPath(type, id);
      const onDisk = fs.existsSync(file);
      if (!before && !onDisk) throw new BadgerError(404, this.missingText(id));
      if (opts.guard && before) this.refuseUnread(before, null, actor);
      if (onDisk) this.moveToTrash(id, file);
      this.removed(id, actor, task);
    });
  }

  /** The id an entry has now, if `id` is one it had before its id was changed. */
  newIdOf(id: string): string | undefined {
    const now = readJson<Record<string, string>>(this.idsFile())?.[id];
    return now && this.entities.has(now) ? now : undefined;
  }

  missingText(id: string): string {
    const now = this.newIdOf(id);
    return now ? `"${id}" now has the id "${now}". Use that one` : `There is no entry "${id}"`;
  }

  /**
   * Gives entries a new id that says nothing about them, and moves every mention of the old id with it: in all
   * entries, in the project file and in the project's own records (history, review marks, activity). What the
   * entries say does not change, so nothing is marked for review. Returns old id -> new id.
   */
  recode(ids: string[] | 'all', opts: { dryRun?: boolean } = {}): Record<string, string> {
    return this.transact(() => {
      this.rescan();
      const broken = this.loadProblems();
      if (broken.length) throw new BadgerError(409, `${broken[0].file} cannot be read: ${broken[0].message}. Put that right first`);
      const targets = ids === 'all'
        ? [...this.entities.keys()].filter((id) => !isCodeId(id))
        : [...new Set(ids)].map((id) => this.requireWritable(id).id);
      const map: Record<string, string> = {};
      const given = new Set<string>();
      for (const id of targets) {
        const type = this.typeOf(id);
        const next = makeCodeId(type, (x) => given.has(x) || this.entities.has(x) || !!this.review[x]
          || fs.existsSync(this.entityPath(type, x)) || fs.existsSync(this.historyFile(x)));
        given.add(next);
        map[id] = next;
      }
      if (opts.dryRun || !targets.length) return map;

      createSnapshot(this.dir, 'before new ids');
      // Longest first, so that an id which begins another is not taken for it. A file name such as media/<id>.png is left alone.
      const alternatives = [...targets].sort((a, b) => b.length - a.length).join('|'); // ids hold only a-z, 0-9 and "-"
      const pattern = new RegExp(`(?<![a-z0-9/_.-])(?:${alternatives})(?![a-z0-9_-]|\\.[a-z0-9])`, 'g');
      const move = (text: string): string => text.replace(pattern, (id) => map[id]);
      const rewrite = (file: string, to = file): void => {
        if (!fs.existsSync(file)) return;
        const before = readTextFile(file);
        const after = move(before);
        if (after !== before || to !== file) writeFileAtomic(to, after, this.tmpDir());
        if (to !== file) fs.rmSync(file, { force: true });
      };

      for (const e of this.list()) rewrite(this.entityPath(e.type, e.id), this.entityPath(e.type, map[e.id] ?? e.id));
      rewrite(path.join(this.dir, 'project.json'));
      for (const file of listDir(path.join(this.badgerDir, 'history'))) {
        if (!file.isFile() || !file.name.endsWith('.jsonl')) continue;
        const id = file.name.slice(0, -'.jsonl'.length);
        rewrite(this.historyFile(id), this.historyFile(map[id] ?? id));
      }
      rewrite(this.activityFile());
      rewrite(this.readsFile());
      const earlier = readJson<Record<string, string>>(this.idsFile()) ?? {};
      for (const [old, now] of Object.entries(earlier)) if (map[now]) earlier[old] = map[now];
      writeFileAtomic(this.idsFile(), toJson({ ...earlier, ...map }), this.tmpDir());

      // What is in memory and in the shared records is now about ids that are gone: take it all from disk again.
      this.review = JSON.parse(move(toJson(this.review))) as Record<string, ReviewMark>;
      this.reviewDirty = true;
      this.entities.clear();
      this.hashes.clear();
      this.merges.clear();
      this.lastActor.clear();
      this.recorded = {};
      this.recordedDirty = true;
      this.activityOffset = fs.statSync(this.activityFile(), { throwIfNoEntry: false })?.size ?? 0;
      const project = readProjectFile(path.join(this.dir, 'project.json'));
      if (project.state === 'ok') {
        this.project = project.value;
        this.hashes.set(PROJECT_ID, project.hash);
        this.recorded[PROJECT_ID] = project.hash;
        this.emit({ type: 'project', project: project.value, by: 'agent', at: new Date().toISOString() });
      }
      for (const key of COLLECTION_KEYS) {
        for (const file of listDir(path.join(this.dir, key))) {
          if (!file.isFile() || !isEntityFileName(file.name)) continue;
          const read = readEntityFile(path.join(this.dir, key, file.name), key);
          if (read.state !== 'ok') {
            throw new BadgerError(500, `${key}/${file.name} could not be read back after its id changed. The snapshot "before new ids" has the project as it was`);
          }
          this.remember(read.value, read.hash);
          this.recorded[read.value.id] = read.hash;
        }
      }
      for (const id of targets) this.emit({ type: 'entity', op: 'delete', id, by: 'agent', at: new Date().toISOString() });
      for (const e of this.list()) this.emit({ type: 'entity', op: 'upsert', entity: e, by: e.updatedBy ?? 'agent', at: e.updatedAt ?? new Date().toISOString() });
      return map;
    });
  }

  /** Folds entries into another of the same collection and moves every reference to it, all of it or nothing. */
  merge(staysId: string, goesIds: string[], actor: string, task?: string, opts: MergeOptions = {}): MergeResult {
    const ids = [...new Set(goesIds)];
    for (const id of [staysId, ...ids]) this.typeOf(id);
    const refusal = mergeRefusal(staysId, ids);
    if (refusal) throw new BadgerError(400, refusal);

    return this.transact(() => {
      this.rescan(); // any entry may refer to these, so all of them have to be current
      const stays = this.requireWritable(staysId);
      const goes = ids.map((id) => this.requireWritable(id));
      if (opts.guard && !opts.dryRun) this.refuseUnreadMerge([stays, ...goes], actor);

      const at = new Date().toISOString();
      const plan = planMerge(stays, goes, this.list(), this.project, { author: actor, at, newId: newEntryId });
      if (opts.dryRun) return { plan, request: null, entities: [], gone: [], project: null };

      const writes = plan.changes.map(({ id, patch }): Write => ({ id, op: 'update', entity: applyPatch(this.requireWritable(id), patch) }));
      if (plan.project) this.refuseIfBroken('project.json');
      const asked = opts.request === false ? null : plan.request;
      const requestId = asked && this.freeId('requests', asked.name);
      if (asked && requestId) {
        writes.push({ id: requestId, op: 'create', entity: { id: requestId, type: 'requests', status: 'seed', ...asked, createdAt: at, createdBy: actor } });
      }
      writes.push(...ids.map((id): Write => ({ id, op: 'delete', entity: null })));

      const marks = ids.flatMap((id) => (this.review[id] ? [this.review[id]] : []));
      const before = new Map(writes.map((w) => [w.id, this.entities.get(w.id) ?? null]));
      const projectBefore = this.project;
      this.commitAll(writes, plan.project && applyPatch(this.project, plan.project), actor, task);

      const undo = newEntryId();
      this.merges.set(undo, {
        entries: writes.map((w) => ({ id: w.id, before: before.get(w.id)!, after: this.entities.get(w.id) ?? null })),
        project: plan.project && { before: projectBefore, after: this.project },
        marks,
      });
      for (const old of [...this.merges.keys()].slice(0, -MAX_MERGES)) this.merges.delete(old);
      return {
        plan, undo, gone: ids, project: plan.project && this.project,
        request: (requestId && this.entities.get(requestId)) || null,
        entities: writes.flatMap((w) => this.entities.get(w.id) ?? []),
      };
    });
  }

  /** Puts back everything a merge changed, all of it or nothing. What was changed elsewhere in those entries since stays. */
  undoMerge(name: string, actor: string, task?: string): MergeAnswer {
    return this.transact(() => {
      const merge = this.merges.get(name);
      if (!merge) throw new BadgerError(404, 'This merge can no longer be undone in one step. The history of each entry has its earlier version');
      this.rescan();
      /** The current value with the merge taken back out of it. */
      const without = <T extends object>(current: T, before: T, after: T, what: string): T => {
        const [now, was, merged] = [current, before, after] as Patch[];
        const keys = changedFields(before, after);
        const edited = keys.filter((key) => stableStringify(now[key]) !== stableStringify(merged[key]));
        if (edited.length) throw new BadgerError(409, `${edited.join(', ')} of ${what} was changed after the merge, so nothing was undone`);
        return applyPatch(current, Object.fromEntries(keys.map((key) => [key, was[key] ?? null])));
      };
      const writes = merge.entries.flatMap(({ id, before, after }): Write[] => {
        if (before && after) return [{ id, op: 'restore', entity: without(this.requireWritable(id), before, after, id) }];
        if (!before) return this.entities.has(id) ? [{ id, op: 'delete', entity: null }] : [];
        if (this.entities.has(id) || fs.existsSync(this.entityPath(before.type, id))) throw new BadgerError(409, `There is a new entry "${id}", so nothing was undone`);
        return [{ id, op: 'restore', entity: before }];
      });
      let project: Project | null = null;
      if (merge.project) {
        this.refuseIfBroken('project.json');
        project = without(this.project, merge.project.before, merge.project.after, 'the project');
      }
      this.commitAll(writes, project, actor, task);
      for (const mark of merge.marks) if (!this.review[mark.id]) { this.review[mark.id] = mark; this.reviewDirty = true; }
      this.merges.delete(name);
      return {
        entities: writes.flatMap((w) => this.entities.get(w.id) ?? []), gone: writes.filter((w) => !w.entity).map((w) => w.id), project: project && this.project,
      };
    });
  }

  updateProject(patch: Patch, actor: string, task?: string): Project {
    return this.transact(() => {
      this.takeInProject();
      this.refuseIfBroken('project.json');
      const next = applyPatch(this.project, patch);
      if (changedFields(this.project, next).length === 0) return this.project;
      return this.commitProject(next, actor, task);
    });
  }

  /** Puts back the state an entry had before a given change. Returns null when that means deleting it. */
  restoreHistory(id: string, entryId: string, actor: string, task?: string): Entity | Project | null {
    return this.transact(() => {
      const entry = this.history(id, Infinity).find((h) => h.entryId === entryId);
      if (!entry) throw new BadgerError(404, `"${id}" has no history entry "${entryId}"`);
      if (id !== PROJECT_ID) return this.putBack(id, entry.before, actor, task);
      if (!entry.before) throw new BadgerError(400, 'There is no earlier version of the project to restore');
      this.takeInProject();
      this.keepBrokenFile('project.json', PROJECT_ID);
      return this.commitProject(entry.before as unknown as Project, actor, task);
    });
  }

  acceptReview(ids: string[] | 'all'): void {
    this.transact(() => {
      for (const id of ids === 'all' ? Object.keys(this.review) : ids) this.dropMark(id);
    });
  }

  /** Undoes every unreviewed change to an entry. */
  revertReview(id: string, actor: string, task?: string): void {
    this.transact(() => {
      this.takeIn(this.typeOf(id), id);
      const mark = this.review[id];
      if (!mark) throw new BadgerError(404, `"${id}" has no unreviewed changes`);
      this.putBack(id, mark.baseline, actor, task);
      this.dropMark(id);
    });
  }

  snapshots(): SnapshotInfo[] { return listSnapshots(this.dir); }
  snapshot(label?: string): SnapshotInfo { return createSnapshot(this.dir, label); }

  // ───────────── write internals ─────────────

  private commit(entity: Entity, op: ActivityEntry['op'], actor: string, task?: string): Entity {
    const { next, content } = this.stampedEntity(entity, actor);
    writeFileAtomic(this.entityPath(entity.type, entity.id), content, this.tmpDir());
    return this.written(next, op, actor, task);
  }

  private commitProject(project: Project, actor: string, task?: string): Project {
    const { next, content } = this.stampedProject(project, actor);
    writeFileAtomic(path.join(this.dir, 'project.json'), content, this.tmpDir());
    return this.writtenProject(next, actor, task);
  }

  /** Several entries, and the project file if given, as one change: if a file cannot be written, those before it are put back. */
  private commitAll(writes: Write[], project: Project | null, actor: string, task?: string): void {
    const ready = writes.map((w) => ({ ...w, file: this.entityPath(this.typeOf(w.id), w.id), stamped: w.entity && this.stampedEntity(w.entity, actor) }));
    const story = project && this.stampedProject(project, actor);
    const putBack: (() => void)[] = [];
    const write = (file: string, content: string): void => {
      const old = fs.existsSync(file) ? retryTransient(() => fs.readFileSync(file)) : null;
      writeFileAtomic(file, content, this.tmpDir());
      putBack.push(() => (old ? writeFileAtomic(file, old, this.tmpDir()) : fs.rmSync(file, { force: true })));
    };
    try {
      for (const { file, stamped } of ready) if (stamped) write(file, stamped.content);
      if (story) write(path.join(this.dir, 'project.json'), story.content);
      for (const { id, file, stamped } of ready) {
        if (stamped) continue;
        const copy = this.moveToTrash(id, file);
        putBack.push(() => retryTransient(() => fs.renameSync(copy, file)));
      }
    } catch (err) {
      for (const undo of putBack.reverse()) {
        try { undo(); }
        catch (failed) { console.error(`[plotbadger] could not put a file back after a failed change: ${(failed as Error).message}`); }
      }
      throw err;
    }
    for (const { id, op, stamped } of ready) {
      if (stamped) this.written(stamped.next, op, actor, task);
      else this.removed(id, actor, task);
    }
    if (story) this.writtenProject(story.next, actor, task);
  }

  private stampedEntity(entity: Entity, actor: string): { next: Entity; content: string } {
    const stamped: Entity = { ...entity, updatedAt: new Date().toISOString(), updatedBy: actor };
    const problems = validateEntity(stamped, entity.id, entity.type);
    if (problems.length) throw new BadgerError(400, problems.join('; '));
    const content = toJson(orderEntityKeys(stamped));
    return { content, next: normalizeEntity(JSON.parse(content)) };
  }

  private stampedProject(project: Project, actor: string): { next: Project; content: string } {
    const stamped: Project = { ...project, updatedAt: new Date().toISOString(), updatedBy: actor };
    const problems = validateProject(stamped);
    if (problems.length) throw new BadgerError(400, problems.join('; '));
    const content = toJson(orderProjectKeys(stamped));
    return { content, next: JSON.parse(content) };
  }

  /** An entry's file has just been written: remember and record it. */
  private written(next: Entity, op: ActivityEntry['op'], actor: string, task?: string): Entity {
    const before = this.entities.get(next.id) ?? null;
    this.problems.delete(relPath(next.type, next.id));
    this.remember(next, contentHash(next));
    this.record(op, actor, before, next, task);
    return next;
  }

  /** An entry's file has just been moved to the trash. */
  private removed(id: string, actor: string, task?: string): void {
    const before = this.entities.get(id);
    this.problems.delete(relPath(this.typeOf(id), id));
    this.forget(id);
    if (before) this.record('delete', actor, before, null, task);
  }

  private writtenProject(next: Project, actor: string, task?: string): Project {
    const before = this.project;
    this.problems.delete('project.json');
    this.project = next;
    this.hashes.set(PROJECT_ID, contentHash(next));
    this.recordProject(actor, before, next, task);
    return next;
  }

  /** Makes `target` the current state of an entry (null = it should not exist). */
  private putBack(id: string, target: Entity | null, actor: string, task?: string): Entity | null {
    const type = this.typeOf(id);
    this.takeIn(type, id);
    if (!target) {
      if (this.entities.has(id) || fs.existsSync(this.entityPath(type, id))) this.remove(id, actor, task);
      return null;
    }
    this.keepBrokenFile(relPath(type, id), id);
    return this.commit(target, 'restore', actor, task);
  }

  private requireWritable(id: string): Entity {
    const type = this.typeOf(id);
    this.takeIn(type, id);
    this.refuseIfBroken(relPath(type, id));
    const current = this.entities.get(id);
    if (!current) throw new BadgerError(404, this.missingText(id));
    return current;
  }

  private refuseIfBroken(rel: string): void {
    const message = this.problems.get(rel);
    if (message) throw new BadgerError(409, `${rel} cannot be read, so it was not changed. Fix the file first: ${message}`);
  }

  /** Before deliberately replacing an unreadable file, keep a copy of what someone wrote in it. */
  private keepBrokenFile(rel: string, id: string): void {
    const file = path.join(this.dir, rel);
    if (this.problems.has(rel) && fs.existsSync(file)) this.moveToTrash(id, file);
  }

  private moveToTrash(id: string, file: string): string {
    const target = this.trashPath(id);
    retryTransient(() => fs.renameSync(file, target));
    return target;
  }

  private trashPath(id: string): string {
    const dir = path.join(this.badgerDir, 'trash');
    fs.mkdirSync(dir, { recursive: true });
    const base = path.join(dir, `${id}__${fileStamp(new Date())}`);
    let target = `${base}.json`;
    for (let n = 2; fs.existsSync(target); n++) target = `${base}-${n}.json`;
    return target;
  }

  private remember(entity: Entity, hash: string): void {
    this.entities.set(entity.id, entity);
    this.hashes.set(entity.id, hash);
  }

  private forget(id: string): void {
    this.entities.delete(id);
    this.hashes.delete(id);
  }

  private setRecorded(id: string, hash: string | undefined): void {
    if (this.recorded[id] === hash) return;
    if (hash === undefined) delete this.recorded[id];
    else this.recorded[id] = hash;
    this.recordedDirty = true;
  }

  // ───────────── what agents have read ─────────────

  /**
   * Throws if the author changed any field that `next` replaces (null: any field at all) and this agent has
   * not read it since. The error carries the current values, so those fields then count as read.
   */
  private refuseUnread(current: Entity, next: Entity | null, actor: string): void {
    const unread = this.takeUnread(current, next, actor);
    if (unread.length) throw new UnreadChangeError(current.id, next ? 'update' : 'delete', unread);
  }

  /** The same for a merge, which concerns every field of each entry. One refusal names them all. */
  private refuseUnreadMerge(entries: Entity[], actor: string): void {
    const [first, ...others] = entries.map((e) => ({ id: e.id, fields: this.takeUnread(e, null, actor) })).filter((x) => x.fields.length);
    if (first) throw new UnreadChangeError(first.id, 'merge', first.fields, others);
  }

  /** The fields of `current` that `next` replaces and the author changed after this agent last read them. They then count as read. */
  private takeUnread(current: Entity, next: Entity | null, actor: string): UnreadField[] {
    if (!isAgent(actor)) return [];
    const replaced = next && new Set(changedFields(current, next));
    const reads = this.loadReads()[actor];
    const readAt = (key: string): number => (isRecord(reads) ? Date.parse(String(reads[key])) || 0 : 0);
    const looked = new Set<string>();
    const unread: UnreadField[] = [];
    for (const change of this.history(current.id, Infinity)) { // newest first, so the first hit for a field is the latest
      if (!isRecord(change) || change.by !== 'user' || !Array.isArray(change.fields)) continue;
      const changedAt = Date.parse(change.at);
      if (Number.isNaN(changedAt)) continue;
      for (const key of change.fields) {
        if (looked.has(key) || (replaced && !replaced.has(key))) continue;
        looked.add(key);
        const seen = Math.max(readAt(current.id), readAt(`${current.id}.${key}`));
        if (changedAt >= seen) unread.push({ key, at: change.at, value: current[key], wasRead: seen > 0 });
      }
    }
    if (unread.length) this.saveReads(actor, unread.map((f) => `${current.id}.${f.key}`), new Date().toISOString());
    return unread;
  }

  /** Missing or damaged counts as empty: at worst an agent is shown something it had already read. */
  private loadReads(): Reads {
    const reads = readJson<Reads>(this.readsFile());
    return isRecord(reads) ? reads as Reads : {};
  }

  private saveReads(actor: string, keys: string[], at: string): void {
    const reads = this.loadReads();
    const mine = isRecord(reads[actor]) ? reads[actor] : {};
    for (const key of keys) if (!(Date.parse(mine[key]) > Date.parse(at))) mine[key] = at;
    writeFileAtomic(this.readsFile(), toJson({ ...reads, [actor]: mine }), this.tmpDir());
  }

  // ───────────── history, activity, review ─────────────

  private record(op: ActivityEntry['op'], by: string, before: Entity | null, after: Entity | null, task?: string): void {
    const e = (after ?? before)!;
    const entry: ActivityEntry = {
      entryId: newEntryId(), at: new Date().toISOString(), by, op, id: e.id, type: e.type, name: e.name,
      fields: op === 'delete' ? [] : changedFields(before, after), ...taskOf(by, task),
    };
    this.append(entry, before, after);
    this.setRecorded(e.id, after ? this.hashes.get(e.id) : undefined);
    this.updateMark(e.id, before, after, entry);
    this.emit(after
      ? { type: 'entity', op: 'upsert', entity: after, by, at: entry.at }
      : { type: 'entity', op: 'delete', id: e.id, by, at: entry.at });
    this.emit({ type: 'activity', entry });
  }

  private recordProject(by: string, before: Project | null, after: Project, task?: string): void {
    const entry: ActivityEntry = {
      entryId: newEntryId(), at: new Date().toISOString(), by, op: 'project', id: PROJECT_ID, name: after.title, fields: changedFields(before, after), ...taskOf(by, task),
    };
    this.append(entry, before as unknown as Entity, after as unknown as Entity);
    this.setRecorded(PROJECT_ID, this.hashes.get(PROJECT_ID));
    this.emit({ type: 'project', project: after, by, at: entry.at });
    this.emit({ type: 'activity', entry });
  }

  private append(entry: ActivityEntry, before: Entity | null, after: Entity | null): void {
    const history: HistoryEntry = { ...entry, before, after };
    fs.mkdirSync(path.join(this.badgerDir, 'history'), { recursive: true });
    appendLine(this.historyFile(entry.id), JSON.stringify(history));
    appendLine(this.activityFile(), JSON.stringify(entry));
    this.activityOffset = fs.statSync(this.activityFile()).size;
  }

  /** The content last recorded for an id: undefined = never seen, null = recorded as deleted. */
  private lastRecordedContent(id: string): Entity | null | undefined {
    return readJsonLines<HistoryEntry>(this.historyFile(id)).at(-1)?.after;
  }

  private updateMark(id: string, before: Entity | null, after: Entity | null, change: ActivityEntry): void {
    const existing = this.review[id];
    const byUser = change.by === 'user';
    if (!existing && byUser) return;
    const baseline = existing ? existing.baseline : before;
    const fields = changedFields(baseline, after);
    const backToBaseline = baseline && after ? fields.length === 0 : !baseline && !after;
    if (backToBaseline || (byUser && !after)) { this.dropMark(id); return; }
    const { by, at, task } = byUser ? existing : change;
    this.review[id] = {
      id,
      kind: !after ? 'deleted' : !baseline ? 'created' : 'updated',
      by,
      at,
      fields: after ? fields : [],
      baseline,
      ...(task ? { task } : {}),
    };
    this.reviewDirty = true;
  }

  private dropMark(id: string): void {
    if (!Object.hasOwn(this.review, id)) return;
    delete this.review[id];
    this.reviewDirty = true;
  }

  // ───────────── taking in what is on disk ─────────────

  /**
   * Compares one entity file with what is known and records an outside change if there is one.
   * Returns false, having done nothing, if the file looks broken or gone and `final` is not set.
   */
  private syncEntity(type: CollectionKey, id: string, final: boolean): boolean {
    const rel = relPath(type, id);
    const read = readEntityFile(this.entityPath(type, id), type);
    const owned = collectionOfId(id)?.key === type; // false for a misplaced file such as characters/loc-x.json

    if (read.state === 'missing') {
      if (!owned || (!this.entities.has(id) && !this.recorded[id])) { this.problems.delete(rel); return true; }
      if (!final) return false;
      this.problems.delete(rel);
      const before = this.entities.get(id) ?? this.lastRecordedContent(id) ?? null;
      const alreadyRecorded = !this.recorded[id] && !this.lastRecordedContent(id);
      this.forget(id);
      if (alreadyRecorded || !before) {
        this.setRecorded(id, undefined);
        this.emit({ type: 'entity', op: 'delete', id, by: this.lastActor.get(id) ?? 'agent', at: new Date().toISOString() });
      } else {
        fs.writeFileSync(this.trashPath(id), toJson(orderEntityKeys(before)));
        this.record('delete', 'agent', before, null);
      }
      return true;
    }

    if (read.state === 'bad') {
      if (!final) return false;
      this.problems.set(rel, read.message);
      if (owned && !this.entities.has(id)) { // just opened: show the last good version, as a running server would
        const known = this.lastRecordedContent(id);
        if (known) this.remember(known, contentHash(known));
      }
      return true;
    }

    this.problems.delete(rel);
    const { value: entity, hash } = read;
    const inMemory = this.entities.get(id);
    const memoryHash = this.hashes.get(id);
    if (memoryHash === hash && this.recorded[id] === hash) return true; // our own write

    if (this.recorded[id] !== hash) {
      const last = this.lastRecordedContent(id);
      if (this.recorded[id] === undefined && last && contentHash(last) === hash) {
        this.setRecorded(id, hash); // recorded, but a crash came before state.json was written
      } else {
        const before = (memoryHash !== undefined && memoryHash === this.recorded[id] ? inMemory : last !== undefined ? last : inMemory) ?? null;
        const actor = entity.updatedBy && entity.updatedBy !== before?.updatedBy ? entity.updatedBy : 'agent';
        this.remember(entity, hash);
        if (!before || changedFields(before, entity).length) this.record(before ? 'update' : 'create', actor, before, entity);
        else { // only stamps or formatting
          this.setRecorded(id, hash);
          this.emit({ type: 'entity', op: 'upsert', entity, by: actor, at: new Date().toISOString() });
        }
        return true;
      }
    }
    if (memoryHash !== hash) { // another process made and recorded this change
      this.remember(entity, hash);
      const by = this.lastActor.get(id) ?? entity.updatedBy ?? 'agent';
      this.emit({ type: 'entity', op: 'upsert', entity, by, at: entity.updatedAt ?? new Date().toISOString() });
    }
    return true;
  }

  private syncProject(final: boolean): boolean {
    const read = readProjectFile(path.join(this.dir, 'project.json'));
    if (read.state !== 'ok') {
      if (final) this.problems.set('project.json', read.state === 'missing' ? 'the file is missing' : read.message);
      return final;
    }
    this.problems.delete('project.json');
    const { value: project, hash } = read;
    const known = this.recorded[PROJECT_ID];
    const memoryHash = this.hashes.get(PROJECT_ID);
    if (memoryHash === hash && known === hash) return true;
    const last = this.lastRecordedContent(PROJECT_ID) as unknown as Project | undefined;
    const before = memoryHash !== undefined && memoryHash === known ? this.project : last;
    this.project = project;
    this.hashes.set(PROJECT_ID, hash);
    const by = project.updatedBy && project.updatedBy !== before?.updatedBy ? project.updatedBy : 'agent';
    if (known !== undefined && known !== hash && changedFields(before ?? null, project).length) {
      this.recordProject(by, before ?? null, project);
    } else {
      this.setRecorded(PROJECT_ID, hash);
      this.emit({ type: 'project', project, by: this.lastActor.get(PROJECT_ID) ?? by, at: project.updatedAt ?? new Date().toISOString() });
    }
    return true;
  }

  private takeIn(type: CollectionKey, id: string): void {
    if (this.syncEntity(type, id, false)) return;
    sleepSync(SETTLE_MS);
    this.syncEntity(type, id, true);
  }

  private takeInProject(): void {
    if (this.syncProject(false)) return;
    sleepSync(SETTLE_MS);
    this.syncProject(true);
  }

  /** Compares the whole folder with what is known. Used on opening and when the watcher cannot say what changed. */
  private rescan(): void {
    const unsettled: (() => void)[] = [];
    const sync = (type: CollectionKey, id: string): void => {
      if (!this.syncEntity(type, id, false)) unsettled.push(() => this.syncEntity(type, id, true));
    };
    if (!this.syncProject(false)) unsettled.push(() => this.syncProject(true));

    const found = new Set(['project.json']);
    for (const folder of listDir(this.dir)) {
      if (!folder.isDirectory() || folder.name.startsWith('.') || IGNORED_FOLDERS.has(folder.name)) continue;
      for (const file of listDir(path.join(this.dir, folder.name))) {
        if (!file.isFile() || !isEntityFileName(file.name)) continue;
        const rel = `${folder.name}/${file.name}`;
        found.add(rel);
        if (isCollection(folder.name)) sync(folder.name, file.name.slice(0, -5));
        else this.problems.set(rel, unknownFolderMessage(folder.name));
      }
    }
    for (const id of new Set([...this.entities.keys(), ...Object.keys(this.recorded)])) {
      const type = collectionOfId(id)?.key;
      if (type && !found.has(relPath(type, id))) sync(type, id);
    }
    for (const rel of [...this.problems.keys()]) if (!found.has(rel)) this.problems.delete(rel);

    if (unsettled.length) {
      sleepSync(SETTLE_MS);
      for (const retry of unsettled) retry();
    }
  }

  // ───────────── watching ─────────────

  private startWatching(): void {
    this.watcher = fs.watch(this.dir, { recursive: true }, (event, filename) => this.onFileEvent(event, filename));
    this.watcher.on('error', () => {
      this.watcher?.close();
      setTimeout(() => {
        if (this.closed || !fs.existsSync(this.dir)) return;
        this.startWatching();
        this.schedule(RESCAN);
      }, 1000).unref();
    });
  }

  private onFileEvent(event: string, filename: string | null): void {
    if (filename === null) { this.schedule(RESCAN); return; } // too many changes at once for the OS to list
    const parts = filename.split(/[\\/]/);
    const [folder, file] = parts;
    if (folder === '.badger' && file === 'presence') this.heartbeatListener?.();
    if (folder.startsWith('.') || IGNORED_FOLDERS.has(folder)) return;
    if (parts.length === 1) {
      if (folder === 'project.json') this.schedule('project.json');
      else if (event === 'rename' && !path.extname(folder)) this.schedule(RESCAN); // a folder appeared or went away
    } else if (parts.length === 2 && isEntityFileName(file)) {
      this.schedule(`${folder}/${file}`);
    }
  }

  private schedule(key: string, delay = DEBOUNCE_MS, settled = false): void {
    if (this.closed) return;
    this.pending.set(key, { due: Date.now() + delay, settled });
    this.armTimer();
  }

  private armTimer(): void {
    clearTimeout(this.timer);
    if (this.closed || this.pending.size === 0) return;
    const next = Math.min(...[...this.pending.values()].map((p) => p.due));
    this.timer = setTimeout(() => this.processPending(), Math.max(0, next - Date.now()));
  }

  private processPending(): void {
    const now = Date.now();
    const due = [...this.pending].filter(([, p]) => p.due <= now);
    for (const [key] of due) this.pending.delete(key);
    try {
      if (due.length && fs.existsSync(this.dir)) {
        this.transact(() => {
          for (const [key, { settled }] of due) {
            if (!this.syncPath(key, settled)) this.schedule(key, SETTLE_MS, true);
          }
        });
      }
    } catch (err) {
      console.error(`[plotbadger] could not process file changes in ${this.dir}: ${(err as Error).message}`);
      for (const [key] of due) if (!this.pending.has(key)) this.schedule(key, 1000);
    }
    this.armTimer();
  }

  private syncPath(key: string, final: boolean): boolean {
    if (key === RESCAN) { this.rescan(); return true; }
    if (key === 'project.json') return this.syncProject(final);
    const [folder, file] = key.split('/');
    if (isCollection(folder)) return this.syncEntity(folder, file.slice(0, -5), final);
    if (fs.existsSync(path.join(this.dir, key))) this.problems.set(key, unknownFolderMessage(folder));
    else this.problems.delete(key);
    return true;
  }

  // ───────────── transactions and events ─────────────

  private transact<T>(fn: () => T): T {
    if (this.inTransaction) return fn();
    // Never recreate a project folder that was moved or deleted while we had it open.
    if (!fs.existsSync(this.dir)) throw new BadgerError(404, `The project folder ${this.dir} no longer exists`);
    fs.mkdirSync(this.badgerDir, { recursive: true });
    const problemsBefore = JSON.stringify([...this.problems]);
    try {
      return withFileLock(path.join(this.badgerDir, 'lock'), () => {
        this.inTransaction = true;
        try {
          this.loadShared();
          return fn();
        } finally {
          this.inTransaction = false;
          this.saveShared(); // also after an error: an outside change may have been taken in before it
        }
      });
    } finally {
      if (JSON.stringify([...this.problems]) !== problemsBefore) this.emit({ type: 'problems', problems: this.loadProblems() });
      this.deliver();
    }
  }

  /** Other processes write these files too, so they are read afresh each time. */
  private loadShared(): void {
    this.recorded = readJson<Record<string, string>>(this.stateFile()) ?? this.recordedFromHistory();
    const reviewText = fs.existsSync(this.reviewFile()) ? readTextFile(this.reviewFile()) : '';
    if (reviewText !== this.reviewText) {
      try {
        const parsed: unknown = JSON.parse(reviewText || '{}');
        if (!isRecord(parsed)) throw new Error('not an object');
        this.review = parsed as Record<string, ReviewMark>;
      } catch {
        fs.renameSync(this.reviewFile(), `${this.reviewFile()}.unreadable-${fileStamp(new Date())}`);
        this.review = {};
      }
      this.reviewText = reviewText;
      this.emit({ type: 'review', review: this.review });
    }
    this.readNewActivity();
  }

  /** state.json is missing or damaged: work it out from the last history entry of every id. */
  private recordedFromHistory(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const file of listDir(path.join(this.badgerDir, 'history'))) {
      if (!file.name.endsWith('.jsonl')) continue;
      const id = file.name.slice(0, -'.jsonl'.length);
      const content = this.lastRecordedContent(id);
      if (content) out[id] = contentHash(content);
    }
    this.recordedDirty = true;
    return out;
  }

  private saveShared(): void {
    if (this.reviewDirty) {
      this.reviewText = toJson(this.review);
      writeFileAtomic(this.reviewFile(), this.reviewText, this.tmpDir());
      this.reviewDirty = false;
      this.emit({ type: 'review', review: this.review });
    }
    if (this.recordedDirty) {
      writeFileAtomic(this.stateFile(), toJson(this.recorded), this.tmpDir());
      this.recordedDirty = false;
    }
  }

  /** Announces activity appended by other processes since we last looked. */
  private readNewActivity(): void {
    const size = fs.statSync(this.activityFile(), { throwIfNoEntry: false })?.size ?? 0;
    if (size > this.activityOffset && !this.opening) {
      const fd = fs.openSync(this.activityFile(), 'r');
      const bytes = Buffer.alloc(size - this.activityOffset);
      try { fs.readSync(fd, bytes, 0, bytes.length, this.activityOffset); }
      finally { fs.closeSync(fd); }
      for (const entry of parseJsonLines<ActivityEntry>(bytes.toString('utf8'))) {
        this.lastActor.set(entry.id, entry.by);
        this.emit({ type: 'activity', entry });
      }
    }
    this.activityOffset = size;
  }

  private emit(event: ServerEvent): void {
    if (this.listeners.size) this.queue.push(event);
  }

  /** Events go out only after the change is safely on disk and the lock is released. */
  private deliver(): void {
    const events = this.queue;
    this.queue = [];
    for (const event of events) for (const listener of this.listeners) {
      try { listener(event); }
      catch (err) { console.error(`[plotbadger] event listener failed: ${(err as Error).message}`); }
    }
  }

  private autoSnapshot(): void {
    try {
      if (this.entities.size > 0 && autoSnapshotDue(this.dir)) createSnapshot(this.dir);
    } catch (err) {
      console.error(`[plotbadger] automatic snapshot failed: ${(err as Error).message}`);
    }
  }

  // ───────────── paths and ids ─────────────

  /** A code that says nothing about the entry. BADGER_IDS=names gives ids made from the name, as earlier versions did. */
  private freeId(type: CollectionKey, name: string): string {
    const taken = (x: string): boolean => this.entities.has(x) || !!this.review[x] || fs.existsSync(this.entityPath(type, x));
    return process.env.BADGER_IDS === 'names' ? makeId(type, name, taken) : makeCodeId(type, taken);
  }

  private checkedId(id: unknown): string {
    if (typeof id !== 'string' || !ID_PATTERN.test(id) || id.length > 100) throw new BadgerError(400, `Invalid id ${JSON.stringify(id)}`);
    return id;
  }

  private typeOf(id: string): CollectionKey {
    const def = collectionOfId(this.checkedId(id));
    if (!def) throw new BadgerError(404, `There is no entry "${id}" (unknown id prefix)`);
    return def.key;
  }

  private entityPath(type: CollectionKey, id: string): string { return path.join(this.dir, type, `${id}.json`); }
  private historyFile(id: string): string { return path.join(this.badgerDir, 'history', `${id}.jsonl`); }
  private activityFile(): string { return path.join(this.badgerDir, 'activity.jsonl'); }
  private stateFile(): string { return path.join(this.badgerDir, 'state.json'); }
  private reviewFile(): string { return path.join(this.badgerDir, 'review.json'); }
  private readsFile(): string { return path.join(this.badgerDir, 'reads.json'); }
  private idsFile(): string { return path.join(this.badgerDir, 'ids.json'); }
  private tmpDir(): string { return path.join(this.badgerDir, 'tmp'); }
}

// ───────────── helpers ─────────────

const isAgent = (actor: string): boolean => actor === 'agent' || actor.startsWith('agent:');
const relPath = (type: string, id: string): string => `${type}/${id}.json`;
const isCollection = (folder: string): folder is CollectionKey => Object.hasOwn(COLLECTION_BY_KEY, folder);
const isEntityFileName = (name: string): boolean => name.endsWith('.json') && !name.startsWith('.');
const unknownFolderMessage = (folder: string): string =>
  `"${folder}" is not a collection, so this file is ignored. Folders are: ${COLLECTION_KEYS.join(', ')}`;

function taskOf(by: string, task: unknown): { task?: string } {
  const text = by === 'user' ? undefined : cleanTask(task);
  return text ? { task: text } : {};
}

/** Shallow merge. Null and empty values remove the key; id, type and the stamps are not the caller's to set. */
function applyPatch<T extends object>(current: T, patch: Patch): T {
  const next = { ...current } as Patch;
  for (const [key, value] of Object.entries(patch)) {
    if (key === '__proto__') throw new BadgerError(400, '"__proto__" is not a usable field name');
    if (key === 'id' || key === 'type' || MANAGED_KEYS.has(key)) continue;
    if (isEmptyValue(value)) delete next[key];
    else next[key] = value;
  }
  return next as T;
}

function parseJsonLines<T>(text: string): T[] {
  const out: T[] = [];
  for (const line of text.split('\n')) {
    if (!line.trim()) continue;
    try { out.push(JSON.parse(line)); }
    catch { /* a line cut short by a crash; the others are still good */ }
  }
  return out;
}

function readJsonLines<T>(file: string): T[] {
  return fs.existsSync(file) ? parseJsonLines<T>(retryTransient(() => fs.readFileSync(file, 'utf8'))) : [];
}

function readJson<T>(file: string): T | undefined {
  if (!fs.existsSync(file)) return undefined;
  try { return JSON.parse(readTextFile(file)); }
  catch { return undefined; }
}
