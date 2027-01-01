// The `badger` command. Works on the project files through ProjectStore; no running server is needed.
// Output is plain, compact text meant to be read by an agent. See cli/help.ts for the reference.

import fs from 'node:fs';
import path from 'node:path';
import type { ActivityEntry, CheckIssue, Entity, ImageRef, Note } from '../shared/types.ts';
import { COLLECTIONS, COLLECTION_BY_KEY } from '../shared/schema.ts';
import type { CollectionDef } from '../shared/schema.ts';
import { customValues, fieldOptions, matchOption } from '../shared/options.ts';
import { buildIndex, entityEdges, inBranch } from '../shared/graph.ts';
import type { RefEdge } from '../shared/graph.ts';
import { runChecks } from '../shared/checks.ts';
import { entityToMarkdown, exportBundle } from '../shared/export.ts';
import { cleanTask, isRecord } from '../shared/validate.ts';
import { APP_ROOT, loadConfig } from '../server/config.ts';
import { BadgerError, decodeText, newEntryId, readTextFile } from '../server/fsutil.ts';
import { leaveHeartbeat } from '../server/heartbeat.ts';
import { MAX_MEDIA_BYTES, saveMedia } from '../server/media.ts';
import type { Beat } from '../server/heartbeat.ts';
import { ProjectStore, UnreadChangeError } from '../server/projectStore.ts';
import type { Patch } from '../server/projectStore.ts';
import { createProject, isProject, listProjects } from '../server/projects.ts';
import { activityCells, mergeRuns, parseBy, parseSince, refusalText } from './activity.ts';
import { build, dev, start, typecheck } from './app.ts';
import { optionLabel } from '../shared/options.ts';
import { UsageError, assignmentsToPatch, isKnownKey, parseArgv, parseAssignments, resolveCollection } from './args.ts';
import type { Args } from './args.ts';
import { agentGuide, withGuide } from './agentGuide.ts';
import { BASE_FIELDS, HELP, describeCollection, describeSchema } from './help.ts';

const print = (text: string): void => { process.stdout.write(text.endsWith('\n') ? text : `${text}\n`); };
const printJson = (value: unknown): void => print(JSON.stringify(value, null, 2));
/** Advice that should not end up in piped output. */
const hint = (text: string): void => { process.stderr.write(`note: ${text}\n`); };
const oneLine = (text: unknown): string => (typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '');
const row = (...cells: (string | undefined)[]): string => cells.map((c) => oneLine(c)).filter(Boolean).join(' · ');

interface Context {
  args: Args;
  /** Positional arguments after the command name. */
  rest: string[];
  actor: string;
  /** What the agent says it is doing; recorded with every change. */
  task: string | undefined;
  config: ReturnType<typeof loadConfig>;
  store(): ProjectStore;
  /** Says what the command worked on, for the heartbeat that tells the app an agent is at work. */
  did(what: Worked): void;
}

/** The entry a command worked on, or how many it read. */
type Worked = Pick<Beat, 'id' | 'name' | 'other' | 'count' | 'dry'>;
const entry = (e: Entity): Worked => ({ id: e.id, name: e.name });

const COMMANDS: Record<string, (c: Context) => void | number | Promise<number>> = {
  start: ({ args }) => start({ port: args.value('port'), projectsDir: args.value('projects-dir') }, args.has('open')),
  dev: ({ args }) => dev({ projectsDir: args.value('projects-dir') }),
  build: () => build(),
  typecheck: () => typecheck(),
  help: () => print(HELP),
  /** The short working instructions for agents. --write brings the copy in the root CLAUDE.md up to date. */
  guide({ args }) {
    if (!args.has('write')) { print(agentGuide('app')); return; }
    const file = path.join(APP_ROOT, 'CLAUDE.md');
    const now = fs.readFileSync(file, 'utf8');
    const next = withGuide(now.replace(/\r\n/g, '\n'), 'app');
    if (next === undefined) throw new UsageError('CLAUDE.md has no place for the guide: its two marker lines are missing.');
    if (next !== now) fs.writeFileSync(file, next);
    print(next === now ? 'CLAUDE.md is up to date.' : 'CLAUDE.md updated.');
  },
  schema: ({ rest }) => print(rest[0] ? `${describeCollection(resolveCollection(rest[0]))}\n\n${BASE_FIELDS}` : describeSchema()),

  projects({ config, args }) {
    const projects = listProjects(config.projectsDir);
    if (args.has('json')) return printJson(projects);
    if (!projects.length) return print(`No projects in ${config.projectsDir}. Create one with: badger new-project "Title"`);
    for (const p of projects) print(row(p.slug, p.title, `${p.entityCount} entries`, p.dir));
  },

  'new-project'({ config, args, rest }) {
    if (!rest[0]) throw new UsageError('Give the project a title: badger new-project "Title"');
    const info = createProject(config.projectsDir, rest.join(' '), args.value('slug'));
    print(`created project ${info.slug}  (${info.dir})`);
  },

  /** Copies the bundled example project into the projects folder, so there is something to look at. */
  demo({ config }) {
    const from = path.join(APP_ROOT, 'examples', 'red-riding-hood');
    const to = path.join(config.projectsDir, 'red-riding-hood');
    if (!fs.existsSync(from)) throw new BadgerError(404, 'The example project is missing from examples/red-riding-hood.');
    if (fs.existsSync(to)) return print(`The demo project is already there: ${to}`);
    fs.cpSync(from, to, { recursive: true });
    print(`copied the demo project to ${to}\nStart the tool with: badger start --open`);
  },

  status({ store }) {
    const s = store();
    const entities = s.list();
    print(`${s.project.title} (${s.slug})\n${s.dir}\n`);
    print('ENTRIES');
    for (const c of COLLECTIONS) {
      const n = entities.filter((e) => e.type === c.key).length;
      if (n) print(`  ${c.key}: ${n}`);
    }
    if (!entities.length) print('  none yet');
    const marks = Object.values(s.reviewMarks());
    print(`\nUNREVIEWED CHANGES: ${marks.length}`);
    for (const m of marks) print(`  ${row(m.id, m.kind, `by ${m.by}`, m.task && `task: ${m.task}`, Array.isArray(m.fields) ? m.fields.join(', ') : '')}`);
    const recent = mergeRuns(readActivity(s).filter((a) => a.by === 'user')).slice(0, 5);
    if (recent.length) {
      print('\nLATEST CHANGES BY THE AUTHOR   (more: badger activity --by author)');
      for (const a of recent) print(`  ${row(...activityCells(a))}`);
    }
    const fresh = entities.filter((e) => e.type === 'ideas' && e.status !== 'cut' && String(e.state ?? 'new') === 'new');
    if (fresh.length) {
      print(`\nNEW IDEAS: ${fresh.length}   (badger list ideas state=new)`);
      for (const e of fresh.slice(0, 20)) print(`  ${row(e.id, e.name)}`);
      if (fresh.length > 20) print(`  and ${fresh.length - 20} more`);
    }
    const open = openRequests(entities);
    print(`\nOPEN REQUESTS: ${open.length}`);
    for (const r of open) print(`  ${row(r.id, r.name, aboutText(s, r))}`);
    const problems = s.loadProblems();
    print(`\nFILES WITH PROBLEMS: ${problems.length}`);
    for (const p of problems) print(`  ${p.file}: ${p.message}`);
  },

  activity({ store, args }) {
    const by = args.value('by') === undefined ? undefined : parseBy(args.value('by')!);
    const since = args.value('since');
    const from = since === undefined ? -Infinity : parseSince(since);
    const limit = Number(args.value('limit') ?? 50);
    if (!Number.isInteger(limit) || limit < 1) throw new UsageError('--limit must be 1, 2, 3…');
    const found = readActivity(store()).filter((a) => (!by || by.names.includes(a.by)) && Date.parse(a.at) >= from);
    // --json gives the log as recorded; the text form shows a run of saves to one entry as one line.
    if (args.has('json')) return printJson(found.slice(0, limit));
    const merged = mergeRuns(found);
    const shown = merged.slice(0, limit);
    const what = `by ${by?.label ?? 'everyone'}${since === undefined ? '' : ` since ${since}`}`;
    if (!shown.length) return print(`No changes ${what}.`);
    print(`CHANGES ${what}, newest first: ${shown.length}${merged.length > shown.length ? ` of ${merged.length} (--limit <n> shows more)` : ''}`);
    for (const a of shown) print(row(...activityCells(a)));
  },

  list({ store, args, rest, did }) {
    const def = resolveCollection(rest[0]);
    const s = store();
    const index = buildIndex(s.list());
    const branch = args.value('branch') ?? null;
    if (branch && index.byId.get(branch)?.type !== 'branches') throw new BadgerError(404, `There is no branch "${branch}". See: badger list branches`);
    const wanted = rest.slice(1).map((pair) => {
      const at = pair.indexOf('=');
      if (at < 1) throw new UsageError(`"${pair}" is not a filter. Write it as key=value, for example state=new`);
      return { key: pair.slice(0, at), value: pair.slice(at + 1).trim().toLowerCase() };
    });
    const list = index.byType[def.key]
      .filter((e) => inBranch(e, branch, index) && wanted.every((w) => fieldMatches(e[w.key], w.value)))
      .sort((a, b) => a.name.localeCompare(b.name));
    did({ name: def.plural.toLowerCase(), count: list.length });
    if (args.has('json')) return printJson(list);
    if (!list.length) return print(`no ${def.key}${wanted.length ? ` with ${rest.slice(1).join(' ')}` : ''}`);
    const state = def.fields.find((f) => f.key === 'state');
    for (const e of list) print(row(e.id, e.name, e.status, state && e.state != null && e.state !== '' ? `state: ${optionLabel(state, e.state)}` : undefined, e.summary));
  },

  get({ store, args, rest, actor, did }) {
    const s = store();
    const e = requireEntity(s, rest[0]);
    did(entry(e));
    if (args.has('json')) printJson(e);
    else print(entityToMarkdown(e, buildIndex(s.list()), { includeNotes: true }));
    s.markRead(actor, [e.id]);
  },

  search({ store, rest }) {
    const query = rest.join(' ').trim().toLowerCase();
    if (!query) throw new UsageError('Search for what? badger search <text>');
    let hits = 0;
    for (const e of store().list()) {
      for (const [field, text] of textsOf(e)) {
        const at = text.toLowerCase().indexOf(query);
        if (at < 0) continue;
        hits++;
        const [from, to] = [Math.max(0, at - 40), Math.min(text.length, at + query.length + 60)];
        print(row(e.id, field, `${from > 0 ? '…' : ''}${oneLine(text.slice(from, to))}${to < text.length ? '…' : ''}`));
      }
    }
    if (!hits) print('no matches');
  },

  new({ store, args, rest, actor, task, did }) {
    const def = resolveCollection(rest[0]);
    const fields = { ...readPatchInput(args) };
    Object.assign(fields, assignmentsToPatch(parseAssignments(rest.slice(1)), def, fields as Partial<Entity>));
    const name = args.value('name') ?? fields.name;
    if (typeof name !== 'string' || !name.trim()) throw new UsageError(`A new entry needs a name: badger new ${def.key} --name "…"`);
    if (fields.type !== undefined && fields.type !== def.key) throw new UsageError(`The data says type "${fields.type}" but the command says "${def.key}"`);
    const s = store();
    const e = s.create(def.key, { ...matchChoices(s, def, fields), name }, actor, task);
    did(entry(e));
    if (args.has('json')) printJson(e);
    else print(`created ${e.id}  (${def.key}/${e.id}.json)`);
    adviseOnWrite(s, def, e, Object.keys(fields));
  },

  set({ store, args, rest, actor, task, did }) {
    const [id, ...pairs] = rest;
    if (!id) throw new UsageError('Which entry? badger set <id> key=value');
    const fromInput = readPatchInput(args);
    const assignments = parseAssignments(pairs);
    if (!fromInput && !assignments.length) throw new UsageError(`Nothing to set. Give key=value pairs, --file or --stdin`);
    const s = store();
    const before = requireEntity(s, id);
    did(entry(before));
    const def = COLLECTION_BY_KEY[before.type];
    let keys: string[] = [];
    const after = s.update(id, (current) => {
      const patch = { ...fromInput };
      Object.assign(patch, assignmentsToPatch(assignments, def, { ...current, ...patch }));
      keys = Object.keys(patch);
      return matchChoices(s, def, patch, id);
    }, actor, task, { guard: !args.has('force') });
    if (args.has('json')) printJson(after);
    else print(after === before ? `${id} already had these values; nothing changed` : `updated ${id}: ${keys.join(', ')}`);
    if (before.status === 'locked' && after !== before) hint(`${id} is locked. Locked entries should only change when the author asked for it.`);
    adviseOnWrite(s, def, after, keys);
  },

  rm({ store, args, rest, actor, task, did }) {
    if (!rest[0]) throw new UsageError('Which entry? badger rm <id>');
    const s = store();
    did({ id: rest[0], name: s.get(rest[0])?.name });
    const referrers = [...new Set((buildIndex(s.list()).in.get(rest[0]) ?? []).map((x) => x.from))];
    s.remove(rest[0], actor, task, { guard: !args.has('force') });
    print(`deleted ${rest[0]}  (a copy is in .badger/trash/)`);
    if (referrers.length) hint(`still referred to by ${referrers.join(', ')}`);
  },

  merge({ store, args, rest, actor, task, did }) {
    if (rest.length !== 2) throw new UsageError('Use: badger merge <stays-id> <goes-id>   (the second entry is folded into the first)');
    const s = store();
    const [stays, goes] = rest.map((id) => requireEntity(s, id));
    const dryRun = args.has('dry-run');
    did({ id: stays.id, name: stays.name, other: goes.name, dry: dryRun });
    const { plan, request } = s.merge(stays.id, [goes.id], actor, task, { guard: !args.has('force'), dryRun, request: !args.has('no-request') });
    const list = (heading: string, items: string[]): void => { if (items.length) print(`${heading}: ${items.join(', ')}`); };
    print(dryRun ? `DRY RUN: nothing was changed. This merge would fold ${goes.id} into ${stays.id}.` : `merged ${goes.id} into ${stays.id}`);
    print(`stays: ${row(stays.id, stays.name)}`);
    print(`goes to the trash: ${row(goes.id, goes.name)}`);
    list(`filled from ${goes.id}`, plan.filled);
    list('combined from both', plan.combined);
    if (plan.notKept.length) {
      print(`NOT KEPT from ${goes.id}   (written in a note on ${stays.id})`);
      for (const x of plan.notKept) print(`  ${x.label}: ${oneLine(x.dropped)}`);
    }
    list('references between the two, removed from', plan.unlinked);
    print(`re-pointed to ${stays.id}: ${plan.repointed.join(', ') || 'no other entries'}`);
    list('re-pointed in project.json', Object.keys(plan.project ?? {}));
    if (plan.review.length) {
      print('TO REVIEW   (came from both entries and may not agree)');
      for (const x of plan.review) print(`  ${oneLine(x)}`);
    }
    if (request) print(`request to review this: ${request.id}`);
    if (stays.status === 'locked' || goes.status === 'locked') hint(`${[stays, goes].filter((e) => e.status === 'locked').map((e) => e.id).join(' and ')} is locked. Locked entries should only change when the author asked for it.`);
  },

  link({ store, args, rest, actor, task, did }) {
    const [from, rel, to] = rest;
    if (rest.length !== 3) throw new UsageError('Use: badger link <from-id> <rel> <to-id>   (quote a rel of several words: "pays off")');
    const s = store();
    const known = requireEntity(s, from).links?.some((l) => l.to === to && l.rel === rel);
    did({ id: from, name: s.get(from)?.name, other: requireEntity(s, to).name });
    const note = args.value('note');
    s.update(from, (e) => ({
      links: [...(e.links ?? []).filter((l) => !(l.to === to && l.rel === rel)), { to, rel, ...(note ? { note } : {}) }],
    }), actor, task, { guard: known && !args.has('force') }); // adding a link replaces nothing; repeating one replaces its note
    print(`linked ${from} ${rel} ${to}`);
  },

  note({ store, args, rest, actor, task }) {
    const [id, ...words] = rest;
    const text = words.join(' ').trim();
    if (!id || !text) throw new UsageError('Use: badger note <id> "<text>" [--kind suggestion|question|comment]');
    const kind = args.value('kind') ?? 'comment';
    if (!['suggestion', 'question', 'comment'].includes(kind)) throw new UsageError(`--kind must be suggestion, question or comment, not "${kind}"`);
    const note: Note = { id: newEntryId(), author: actor, at: new Date().toISOString(), kind: kind as Note['kind'], text };
    store().update(id, (e) => ({ notes: [...(e.notes ?? []), note] }), actor, task);
    print(`added ${kind} to ${id}`);
  },

  picture({ store, args, rest, actor, task, did }) {
    const [id, file] = rest;
    if (!id || !file || rest.length !== 2) throw new UsageError('Use: badger picture <id> <image file> [--caption "…"] [--main]');
    const s = store();
    did(entry(requireEntity(s, id)));
    if (!PICTURE_TYPES.test(file)) throw new UsageError(`"${path.basename(file)}" is not a picture. Use a png, jpg, jpeg, webp, gif, avif, bmp or svg file.`);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new UsageError(`There is no file at ${file}`);
    if (fs.statSync(file).size > MAX_MEDIA_BYTES) throw new UsageError(`${path.basename(file)} is larger than ${MAX_MEDIA_BYTES / 1024 / 1024} MB`);
    // The picture is copied into the project's media folder, so the entry never points at a file outside the project.
    const src = saveMedia(s.dir, path.basename(file), fs.readFileSync(file));
    const caption = args.value('caption')?.trim();
    const picture: ImageRef = { src, ...(caption ? { caption } : {}) };
    s.update(id, (e) => {
      const others = (e.images ?? []).filter((i) => i.src !== src);
      return { images: args.has('main') ? [picture, ...others] : [...others, picture] };
    }, actor, task);
    print(`added ${src} to ${id}${args.has('main') ? ' as its main picture' : ''}`);
  },

  recode({ store, args, rest }) {
    const s = store();
    const dryRun = args.has('dry-run');
    const names = new Map(s.list().map((e) => [e.id, e.name]));
    const map = s.recode(rest.length ? rest : 'all', { dryRun });
    const moved = Object.entries(map);
    if (args.has('json')) return printJson(map);
    if (!moved.length) return print('Every id is a plain code already; nothing changed');
    print(dryRun
      ? `DRY RUN: nothing was changed. ${moved.length} ${moved.length === 1 ? 'entry' : 'entries'} would get a new id.`
      : `gave ${moved.length} ${moved.length === 1 ? 'entry' : 'entries'} a new id, and moved every reference`);
    for (const [old, now] of moved) print(`${old} -> ${now} · ${names.get(old) ?? ''}`);
    if (!dryRun) hint('The old ids are kept in .badger/ids.json, and a command given an old id names the new one. The snapshot "before new ids" has the project as it was.');
  },

  unknown({ store, args, rest, actor, task, did }) {
    const [text, ...ids] = rest;
    if (!text?.trim()) throw new UsageError('Use: badger unknown "<what is not known yet>" [<id> …] [--note "<what is known so far>"]');
    const s = store();
    for (const id of ids) requireEntity(s, id);
    const note = args.value('note')?.trim();
    const e = s.create('questions', { name: text.trim(), state: 'open', ...(note ? { summary: note } : {}), ...(ids.length ? { blocks: ids } : {}) }, actor, task);
    did(entry(e));
    print(`recorded as ${e.id}${ids.length ? `, holding up ${ids.join(', ')}` : ''}  (questions/${e.id}.json)`);
  },

  refs({ store, rest }) {
    const s = store();
    const e = requireEntity(s, rest[0]);
    const index = buildIndex(s.list());
    const lines = (edges: RefEdge[], end: 'to' | 'from'): string[] => edges.map((x) => {
      const other = index.byId.get(x[end]);
      const via = x.via === 'field' ? `field ${x.field}` : x.via === 'mention' ? `mentioned in ${x.field}` : 'link';
      return `  ${row(x.rel, x[end], other ? other.name : 'MISSING', via, x.note)}`;
    });
    const out = lines(index.out.get(e.id) ?? [], 'to');
    const inn = lines(index.in.get(e.id) ?? [], 'from');
    print(`${e.id} · ${e.name}\n\nREFERS TO: ${out.length}`);
    out.forEach(print);
    print(`\nREFERENCED BY: ${inn.length}   (the verb belongs to the entry listed)`);
    inn.forEach(print);
  },

  check({ store, args }) {
    const s = store();
    const issues = runChecks(s.list(), s.project);
    const failed = issues.some((i) => i.severity === 'error') ? 1 : 0;
    if (args.has('json')) { printJson(issues); return failed; }
    const problems = s.loadProblems();
    if (problems.length) {
      print(`UNREADABLE FILES (${problems.length})`);
      for (const p of problems) print(`  ${p.file}: ${p.message}`);
      print('');
    }
    printIssues(issues);
    return failed;
  },

  export({ store, args, rest, actor, did }) {
    if (!rest.length) throw new UsageError('Export what? Give ids, a collection, or "all"');
    const format = args.value('format') ?? (args.has('json') ? 'json' : 'md');
    if (format !== 'md' && format !== 'json') throw new UsageError('--format must be md or json');
    const depth = Number(args.value('depth') ?? 0);
    if (!Number.isInteger(depth) || depth < 0) throw new UsageError('--depth must be 0, 1, 2…');
    const s = store();
    const all = s.list();
    const ids = rest.flatMap((word) => {
      if (word === 'all') return all.map((e) => e.id);
      if (s.get(word)) return [word];
      const def = COLLECTIONS.find((c) => [c.key as string, c.plural.toLowerCase()].includes(word.toLowerCase()));
      if (!def) throw new BadgerError(404, `"${word}" is neither an entry id nor a collection`);
      return all.filter((e) => e.type === def.key).map((e) => e.id);
    });
    const read = [...new Set(ids)];
    did({ count: read.length, ...(read.length === 1 ? { id: read[0], name: s.get(read[0])?.name } : {}) });
    const text = exportBundle(ids, buildIndex(all), s.project, {
      format: format === 'json' ? 'json' : 'markdown', depth, includeNotes: args.has('notes'),
      includeProject: args.has('context') || rest.includes('all'), now: new Date().toISOString().slice(0, 10),
    });
    const out = args.value('out');
    if (out) {
      fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
      fs.writeFileSync(out, text);
      print(`wrote ${path.resolve(out)}`);
    } else print(text);
    // An entry whose notes were left out was not written out in full.
    s.markRead(actor, [...new Set(ids)].filter((id) => args.has('notes') || !s.get(id)?.notes?.length));
  },

  /** Says that the agent has finished: the heartbeat this leaves tells the app that it is idle now. */
  done({ store }) {
    store();
    print('noted: the app shows that you have finished');
  },

  requests({ store, args, actor, did }) {
    const s = store();
    const requests = s.list().filter((e) => e.type === 'requests');
    const list = args.has('all') ? requests : openRequests(requests);
    did({ count: list.length });
    // These fields are shown in full below, so an agent can go straight on to answer the request.
    s.markRead(actor, list.map((r) => r.id), ['name', 'state', 'summary', 'body', 'targets', 'response']);
    if (args.has('json')) return printJson(list);
    if (!list.length) return print(args.has('all') ? 'no requests' : 'no open requests');
    for (const r of list) {
      print(row(r.id, r.name, String(r.state ?? 'open'), r.summary));
      if (r.body) print(`    ${oneLine(r.body)}`);
      const about = aboutText(s, r);
      if (about) print(`    ${about}`);
      if (r.response) print(`    response: ${oneLine(r.response)}`);
    }
    hint('when done: badger set <id> state=done "response=What was done and where"');
  },

  snapshot({ store, rest }) {
    const s = store();
    const info = s.snapshot(rest.join(' ') || undefined);
    print(`snapshot ${info.name}  (${info.files} files, in ${path.join(s.dir, '.badger', 'snapshots')})`);
  },
};

// ───────────── helpers ─────────────

/** The whole activity log, newest first, without lines that cannot be read. */
const readActivity = (store: ProjectStore): ActivityEntry[] =>
  store.activity(Infinity).filter((a) => isRecord(a) && !Number.isNaN(Date.parse(a.at)));

const PICTURE_TYPES = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;

function requireEntity(store: ProjectStore, id: string | undefined): Entity {
  if (!id) throw new UsageError('Which entry? Give its id');
  const e = store.get(id);
  if (e) return e;
  const problem = store.loadProblems().find((p) => p.file.endsWith(`/${id}.json`));
  if (problem) throw new BadgerError(409, `${problem.file} cannot be read: ${problem.message}`);
  if (store.newIdOf(id)) throw new BadgerError(404, store.missingText(id));
  const close = store.list().filter((x) => x.id.includes(id) || x.name.toLowerCase().includes(id.toLowerCase())).slice(0, 5);
  throw new BadgerError(404, `There is no entry "${id}"${close.length ? `. Did you mean ${close.map((x) => x.id).join(', ')}?` : ''}`);
}

/** A list filter: the field holds the value (lists: one of them is it). An empty value asks for an unset field. Case is ignored. */
function fieldMatches(held: unknown, value: string): boolean {
  const blank = held == null || held === '' || (Array.isArray(held) && !held.length);
  if (!value) return blank;
  const same = (x: unknown): boolean => (typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean') && String(x).toLowerCase() === value;
  return Array.isArray(held) ? held.some(same) : same(held);
}

const openRequests = (entities: Entity[]): Entity[] =>
  entities.filter((e) => e.type === 'requests' && e.status !== 'cut' && !['done', 'dismissed'].includes(String(e.state ?? 'open')));

/** The entries a request is about, by id and name. The field may have been written by hand. */
function aboutText(store: ProjectStore, request: Entity): string {
  const ids = [request.targets].flat().filter((id): id is string => typeof id === 'string' && !!id);
  return ids.length ? `about: ${ids.map((id) => `${id} (${oneLine(store.get(id)?.name) || 'no such entry'})`).join(', ')}` : '';
}

function readPatchInput(args: Args): Patch | undefined {
  const file = args.value('file');
  if (file && args.has('stdin')) throw new UsageError('Use --file or --stdin, not both');
  if (!file && !args.has('stdin')) return undefined;
  const source = file ?? 'standard input';
  if (file && !fs.existsSync(file)) throw new UsageError(`There is no file ${path.resolve(file)}`);
  let value: unknown;
  try { value = JSON.parse(file ? readTextFile(file) : decodeText(fs.readFileSync(0))); }
  catch (err) { throw new UsageError(`Could not read JSON from ${source}: ${(err as Error).message}`); }
  if (!isRecord(value)) throw new UsageError(`${source} must contain one JSON object of fields, such as { "summary": "…" }`);
  return value;
}

/** Text for an open field that names an existing choice is stored as that choice: "Corporation" as "corporation". */
function matchChoices(store: ProjectStore, def: CollectionDef, patch: Patch, id?: string): Patch {
  const others = store.list().filter((e) => e.id !== id);
  const next = { ...patch };
  for (const f of def.fields) {
    const value = next[f.key];
    if (f.open && typeof value === 'string') next[f.key] = matchOption(fieldOptions(f, customValues(f, others)), value);
  }
  return next;
}

/** Things that are allowed but probably not intended. */
function adviseOnWrite(store: ProjectStore, def: CollectionDef, e: Entity, keys: string[]): void {
  const unknown = keys.filter((k) => !isKnownKey(def, k) && e[k] !== undefined);
  if (unknown.length) hint(`${unknown.join(', ')}: not a field of ${def.key}; saved anyway. See: badger schema ${def.key}`);
  const missing = [...new Set(entityEdges(e).filter((x) => !store.get(x.to)).map((x) => x.to))];
  if (missing.length) hint(`refers to entries that do not exist yet: ${missing.join(', ')}`);
  for (const f of def.fields) {
    if (f.type === 'select' && !f.open && keys.includes(f.key) && typeof e[f.key] === 'string' && !f.options?.some((o) => o.value === e[f.key])) {
      hint(`"${e[f.key]}" is not one of the values of ${f.key}: ${f.options?.map((o) => o.value).join(', ')}`);
    }
  }
}

/** Every piece of text in an entry with the path of the field it is in. */
function textsOf(value: unknown, at = ''): [string, string][] {
  if (typeof value === 'string') return [[at, value]];
  if (Array.isArray(value)) return value.flatMap((v, i) => textsOf(v, `${at}[${i}]`));
  if (!isRecord(value)) return [];
  return Object.entries(value).flatMap(([k, v]) =>
    (!at && ['type', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy'].includes(k) ? [] : textsOf(v, at ? `${at}.${k}` : k)));
}

function printIssues(issues: CheckIssue[]): void {
  if (!issues.length) { print('No issues found.'); return; }
  const count = (s: CheckIssue['severity']): number => issues.filter((i) => i.severity === s).length;
  print(`${count('error')} errors, ${count('warn')} warnings, ${count('info')} notes`);
  // runChecks returns them sorted by severity, then rule.
  let heading = '';
  for (const i of issues) {
    const next = `${{ error: 'ERROR', warn: 'WARNING', info: 'NOTE' }[i.severity]} · ${i.title} [${i.code}]`;
    if (next !== heading) print(`\n${next}`);
    heading = next;
    print(`  ${i.message}  (${i.ids.join(', ')})`);
  }
}

function openStore(args: Args, config: Context['config']): ProjectStore {
  const all = listProjects(config.projectsDir).map((p) => p.slug);
  const wanted = args.value('project') ?? config.defaultProject;
  const slug = wanted ?? (all.length === 1 ? all[0] : undefined);
  const available = all.length ? `Projects: ${all.join(', ')}` : 'There are no projects yet. Create one with: badger new-project "Title"';
  if (!slug) throw new UsageError(`Which project? Add -p <slug>. ${available}`);
  if (!isProject(config.projectsDir, slug)) throw new UsageError(`There is no project "${slug}". ${available}`);
  return new ProjectStore(path.join(config.projectsDir, slug), { watch: false });
}

/** Always an "agent" actor, so that CLI writes can never pass for the author's own and skip review. */
function actorFrom(args: Args): string {
  const name = (args.value('as') ?? process.env.BADGER_ACTOR ?? '').trim().replace(/^agent:/, '');
  return name && name !== 'agent' ? `agent:${name}` : 'agent';
}

async function main(): Promise<number> {
  const args = parseArgv(process.argv.slice(2));
  const [name = 'help', ...rest] = args.positional;
  if (args.has('help')) { print(HELP); return 0; }
  if (!Object.hasOwn(COMMANDS, name)) throw new UsageError(`Unknown command "${name}"`);
  const config = loadConfig({ projectsDir: args.value('projects-dir'), port: args.value('port') });
  let store: ProjectStore | undefined;
  const actor = actorFrom(args);
  const task = cleanTask(args.value('task') ?? process.env.BADGER_TASK);
  const worked: Worked = {};
  let ok = false;
  try {
    const result = await COMMANDS[name]({ args, rest, config, actor, task, store: () => (store ??= openStore(args, config)), did: (what) => { Object.assign(worked, what); } });
    ok = true;
    return typeof result === 'number' ? result : 0;
  } finally {
    // Any command that opened a project, reading or writing, failed or not: the app shows that an agent is at work on it.
    if (store) {
      const id = worked.id ?? (rest[0] && store.get(rest[0]) ? rest[0] : undefined);
      leaveHeartbeat(store.dir, { actor, task, cmd: name, ok, ...worked, id, name: worked.name ?? (id ? store.get(id)?.name : undefined) });
    }
  }
}

// exitCode rather than exit(): on Windows exit() can cut off output that is still being piped.
main().then(
  (code) => { process.exitCode = code; },
  (err: Error) => {
    process.exitCode = err instanceof UsageError ? 2 : 1;
    if (err instanceof UnreadChangeError) { process.stderr.write(`${refusalText(err)}\n`); return; }
    process.stderr.write(`error: ${err.message}\n`);
    if (err instanceof UsageError) {
      process.stderr.write(`
  badger set <id> "summary=New text" status=developing     key=value pairs; quote pairs with spaces
  badger set <id> characters+=char-x tags-=old             add to / remove from a list
  badger set <id> --file patch.json                        best for long text and nested data
  badger help                                              all commands
`);
    } else if (!(err instanceof BadgerError)) process.stderr.write(`${err.stack}\n`);
  },
);
