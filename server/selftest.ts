// End-to-end self-test: a real server on port 4799, a throwaway projects folder, and real CLI processes.
// Run: ./.runtime/node.exe --disable-warning=ExperimentalWarning server/selftest.ts

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type {
  ActivityEntry, AgentPresence, CheckIssue, Entity, HistoryEntry, BadgerState, Project, ProjectInfo, ReviewMark, ServerEvent, SnapshotInfo,
} from '../shared/types.ts';
import { COLLECTION_BY_KEY } from '../shared/schema.ts';
import { matchOption, optionLabel, optionsIn } from '../shared/options.ts';
import { buildIndex } from '../shared/graph.ts';
import { runChecks } from '../shared/checks.ts';
import { exportBundle } from '../shared/export.ts';
import { agentGuide, withGuide } from '../cli/agentGuide.ts';
import { APP_ROOT } from './config.ts';
import { startServer } from './index.ts';
import type { RunningServer } from './index.ts';
import { writeProjectGuide } from './projectGuide.ts';
import { ProjectStore } from './projectStore.ts';

// The checks below name entries by ids made from their names. The check on ids turns this off for its own commands.
process.env.BADGER_IDS = 'names';

const PORT = 4799;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const SLUG = 'test-story-one'; // named explicitly, because badger.config.json may set a default project
const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'plotbadger-selftest-'));
const distDir = path.join(projectsDir, '..', `${path.basename(projectsDir)}-dist`);
/** Made-up homes for the logs of agents, so that the real ones are never looked at. */
const agentHomes = { claude: path.join(distDir, 'agents', 'claude'), codex: path.join(distDir, 'agents', 'codex') };

let passed = 0;
async function check(name: string, fn: () => void | Promise<void>): Promise<void> {
  try { await fn(); }
  catch (err) { console.error(`FAIL ${name}`); throw err; }
  passed++;
  console.log(`ok   ${name}`);
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
async function until<T>(what: string, probe: () => T | undefined | false | null | Promise<T | undefined | false | null>): Promise<T> {
  const deadline = Date.now() + 8000;
  for (;;) {
    const value = await probe();
    if (value) return value;
    if (Date.now() > deadline) throw new Error(`Timed out waiting for ${what}`);
    await sleep(25);
  }
}
/** Long enough for the watcher to have processed everything written so far, twice over. */
const settle = (): Promise<void> => sleep(700);

interface Reply<T> { status: number; data: T }
async function call<T = { error?: string }>(method: string, url: string, body?: unknown, headers: Record<string, string> = {}): Promise<Reply<T>> {
  const res = await fetch(ORIGIN + url, {
    method, headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() as T };
}
async function ok<T>(method: string, url: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  const { status, data } = await call<T>(method, url, body, headers);
  assert.ok(status < 300, `${method} ${url} -> ${status} ${JSON.stringify(data)}`);
  return data;
}

/** fetch() tidies "../" away before sending; this sends the path exactly as written. */
function rawGet(rawPath: string, headers: Record<string, string> = {}): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port: PORT, path: rawPath, headers }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; }).on('end', () => resolve({ status: res.statusCode!, body }));
    }).on('error', reject);
  });
}

interface CliResult { code: number; out: string; err: string }
function badger(args: string[], stdin?: string, env: Record<string, string> = {}, project = SLUG): Promise<CliResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(APP_ROOT, 'cli', 'badger.ts'), ...args, '--projects-dir', projectsDir, '-p', project], { env: { ...process.env, BADGER_ACTOR: '', BADGER_TASK: '', ...env } });
    let [out, err] = ['', ''];
    child.stdout.setEncoding('utf8').on('data', (c) => { out += c; });
    child.stderr.setEncoding('utf8').on('data', (c) => { err += c; });
    child.on('error', reject).on('close', (code) => resolve({ code: code ?? -1, out, err }));
    child.stdin.end(stdin ?? '');
  });
}
async function badgerOk(args: string[], stdin?: string): Promise<string> {
  const r = await badger(args, stdin);
  assert.equal(r.code, 0, `badger ${args.join(' ')} exited with ${r.code}: ${r.err}`);
  return r.out;
}

/** Collects the project's SSE events. */
async function listen(slug: string): Promise<{ events: ServerEvent[]; stop(): void }> {
  const stop = new AbortController();
  const res = await fetch(`${ORIGIN}/api/p/${slug}/events`, { signal: stop.signal });
  assert.equal(res.headers.get('content-type'), 'text/event-stream');
  const events: ServerEvent[] = [];
  void (async () => {
    let buffer = '';
    const decoder = new TextDecoder();
    try {
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        buffer += decoder.decode(chunk, { stream: true });
        const parts = buffer.split('\n\n');
        buffer = parts.pop()!;
        for (const part of parts) if (part.startsWith('data: ')) events.push(JSON.parse(part.slice(6)));
      }
    } catch { /* stopped */ }
  })();
  return { events, stop: () => stop.abort() };
}

async function run(): Promise<void> {
  const info = await ok<ProjectInfo>('POST', '/api/projects', { title: 'Test Störy: One' });
  const slug = info.slug;
  const api = `/api/p/${slug}`;
  const fileOf = (id: string, folder: string): string => path.join(info.dir, folder, `${id}.json`);
  const readEntity = (id: string, folder: string): Entity => JSON.parse(fs.readFileSync(fileOf(id, folder), 'utf8'));
  const writeRaw = (id: string, folder: string, value: unknown): void => {
    fs.mkdirSync(path.dirname(fileOf(id, folder)), { recursive: true });
    fs.writeFileSync(fileOf(id, folder), typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  };
  const state = (): Promise<BadgerState> => ok('GET', `${api}/state`);
  const mark = async (id: string): Promise<ReviewMark | undefined> => (await state()).review[id];
  const activityOf = async (id: string): Promise<ActivityEntry[]> => (await ok<ActivityEntry[]>('GET', `${api}/activity`)).filter((a) => a.id === id);
  const historyOf = (id: string): Promise<HistoryEntry[]> => ok('GET', `${api}/history?id=${id}`);
  const find = async (id: string): Promise<Entity | undefined> => (await state()).entities.find((e) => e.id === id);

  await check('create project', async () => {
    assert.equal(slug, SLUG);
    assert.equal(info.title, 'Test Störy: One');
    assert.deepEqual((await ok<ProjectInfo[]>('GET', '/api/projects')).map((p) => p.slug), [slug]);
    assert.equal((await call('POST', '/api/projects', { title: 'x', slug })).status, 409);
    assert.equal((await call('POST', '/api/projects', { title: '' })).status, 400);
    const s = await state();
    assert.deepEqual([s.entities, s.review, s.problems, s.projectDir], [[], {}, [], info.dir]);
  });

  const { events, stop } = await listen(slug);
  const upserts = (id: string): ServerEvent[] => events.filter((e) => e.type === 'entity' && e.op === 'upsert' && e.entity.id === id);
  await check('event stream says hello', () => until('hello', () => events[0]?.type === 'hello').then(() => {}));

  await check('create entities with references', async () => {
    const act = await ok<Entity>('POST', `${api}/entities`, { type: 'acts', name: 'Act One', order: 1 });
    const beat = await ok<Entity>('POST', `${api}/entities`, { type: 'beats', name: 'The Opening', act: act.id, order: 1, tags: [] });
    const char = await ok<Entity>('POST', `${api}/entities`, { type: 'characters', name: 'Captain', want: 'The truth' });
    const sec = await ok<Entity>('POST', `${api}/entities`, { type: 'secrets', name: 'The Truth', revealBeat: beat.id, keptBy: [char.id] });
    const clue = await ok<Entity>('POST', `${api}/entities`, { type: 'clues', name: 'Torn Page', pointsTo: [sec.id] });
    assert.deepEqual([beat.id, char.id, sec.id, clue.id], ['beat-the-opening', 'char-captain', 'sec-the-truth', 'clue-torn-page']);
    assert.equal(beat.createdBy, 'user');
    assert.equal(beat.status, 'seed');
    assert.ok(!('tags' in beat), 'empty values are not stored');
    const second = await ok<Entity>('POST', `${api}/entities`, { type: 'characters', name: 'Captain' });
    assert.equal(second.id, 'char-captain-2');
    await ok('DELETE', `${api}/entities/${second.id}`);
    assert.equal(fs.readdirSync(path.join(info.dir, '.badger', 'trash')).length, 1);
    const raw = fs.readFileSync(fileOf(clue.id, 'clues'), 'utf8');
    assert.ok(raw.endsWith('}\n'));
    assert.deepEqual(Object.keys(JSON.parse(raw)), ['id', 'type', 'name', 'status', 'pointsTo', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy']);
    const index = buildIndex((await state()).entities);
    assert.deepEqual(index.in.get(sec.id)?.map((x) => x.from), [clue.id]);
  });

  await check('bad input is refused', async () => {
    const post = (body: unknown): Promise<number> => call('POST', `${api}/entities`, body).then((r) => r.status);
    assert.equal(await post({ type: 'nonsense', name: 'x' }), 400);
    assert.equal(await post({ type: 'beats' }), 400);
    assert.equal(await post({ type: 'beats', name: 'x', id: 'char-x' }), 400);
    assert.equal(await post({ type: 'beats', name: 'x', id: '../../x' }), 400);
    assert.equal(await post({ type: 'beats', name: 'x', id: 'beat-the-opening' }), 409);
    assert.equal(await post({ type: 'beats', name: 'x', locations: 'not-a-list' }), 400);
    assert.equal((await call('PATCH', `${api}/entities/beat-the-opening`, { id: 'beat-other' })).status, 400);
    assert.equal((await call('PATCH', `${api}/entities/beat-nope`, { name: 'x' })).status, 404);
  });

  await check('PATCH merges, null removes', async () => {
    const e = await ok<Entity>('PATCH', `${api}/entities/char-captain`, { need: 'Rest', want: null, custom: { kept: true } });
    assert.equal(e.need, 'Rest');
    const onDisk = readEntity('char-captain', 'characters');
    assert.ok(!('want' in onDisk));
    assert.deepEqual(onDisk.custom, { kept: true });
    const before = (await activityOf('char-captain')).length;
    await ok('PATCH', `${api}/entities/char-captain`, { need: 'Rest' });
    assert.equal((await activityOf('char-captain')).length, before, 'a patch that changes nothing is not logged');
  });

  await check('events arrive, and our own writes are not mistaken for outside edits', async () => {
    await until('upsert event', () => upserts('char-captain').length === 2);
    await settle();
    assert.equal(upserts('char-captain').length, 2);
    assert.equal((await activityOf('char-captain')).length, 2);
    assert.deepEqual((await state()).review, {}, 'user edits create no review marks');
  });

  let original: Entity;
  await check('outside edit: event, activity, review mark with baseline', async () => {
    original = readEntity('char-captain', 'characters');
    const text = JSON.stringify({ ...original, fear: 'Silence' });
    writeRaw('char-captain', 'characters', text);
    await until('upsert', () => upserts('char-captain').length === 3);
    const m = (await mark('char-captain'))!;
    assert.deepEqual([m.kind, m.by, m.fields], ['updated', 'agent', ['fear']]);
    assert.deepEqual(m.baseline, original);
    const [latest] = await activityOf('char-captain');
    assert.deepEqual([latest.op, latest.by, latest.fields], ['update', 'agent', ['fear']]);
    await until('review event', () => events.some((e) => e.type === 'review' && e.review['char-captain']));
    assert.equal(fs.readFileSync(fileOf('char-captain', 'characters'), 'utf8'), text, 'the edited file is left exactly as written');
  });

  await check('second outside edit extends the mark and keeps the first baseline', async () => {
    writeRaw('char-captain', 'characters', { ...original, fear: 'Silence', arc: 'Learns to listen', updatedBy: 'agent:claude' });
    const m = await until('extended mark', async () => { const x = await mark('char-captain'); return x?.fields.length === 2 && x; });
    assert.deepEqual([m.by, [...m.fields].sort()], ['agent:claude', ['arc', 'fear']]);
    assert.deepEqual(m.baseline, original);
  });

  await check('review/revert restores the baseline', async () => {
    await ok('POST', `${api}/review/revert`, { id: 'char-captain' });
    const e = (await find('char-captain'))!;
    assert.ok(!('fear' in e) && !('arc' in e));
    assert.equal(e.need, 'Rest');
    assert.equal(await mark('char-captain'), undefined);
    assert.ok(!('fear' in readEntity('char-captain', 'characters')));
  });

  await check('an edit back to the baseline drops the mark', async () => {
    const now = readEntity('char-captain', 'characters');
    writeRaw('char-captain', 'characters', { ...now, fear: 'Heights' });
    await until('mark', () => mark('char-captain'));
    writeRaw('char-captain', 'characters', now);
    await until('no mark', async () => !(await mark('char-captain')));
  });

  await check('outside create, then review/accept', async () => {
    writeRaw('loc-dock', 'locations', { id: 'loc-dock', type: 'locations', name: 'Dock' });
    const m = await until('created mark', () => mark('loc-dock'));
    assert.deepEqual([m.kind, m.baseline, m.fields.includes('name')], ['created', null, true]);
    await ok('POST', `${api}/review/accept`, { ids: ['loc-dock'] });
    assert.equal(await mark('loc-dock'), undefined);
    writeRaw('loc-dock', 'locations', { id: 'loc-dock', type: 'locations', name: 'Old Dock' });
    await until('mark', () => mark('loc-dock'));
    await ok('POST', `${api}/review/accept`, { ids: 'all' });
    assert.deepEqual((await state()).review, {});
    assert.equal((await find('loc-dock'))!.name, 'Old Dock');
  });

  await check('outside delete is copied to trash, and reverting re-creates it', async () => {
    fs.rmSync(fileOf('loc-dock', 'locations'));
    const m = await until('deleted mark', () => mark('loc-dock'));
    assert.deepEqual([m.kind, m.baseline?.name], ['deleted', 'Old Dock']);
    assert.equal(await find('loc-dock'), undefined);
    assert.ok(events.some((e) => e.type === 'entity' && e.op === 'delete' && e.id === 'loc-dock'));
    assert.ok(fs.readdirSync(path.join(info.dir, '.badger', 'trash')).some((f) => f.startsWith('loc-dock__')));
    await ok('POST', `${api}/review/revert`, { id: 'loc-dock' });
    assert.equal(readEntity('loc-dock', 'locations').name, 'Old Dock');
    assert.equal(await mark('loc-dock'), undefined);
  });

  await check('reverting an outside create deletes it', async () => {
    writeRaw('idea-stray', 'ideas', { id: 'idea-stray', type: 'ideas', name: 'Stray' });
    await until('mark', () => mark('idea-stray'));
    await ok('POST', `${api}/review/revert`, { id: 'idea-stray' });
    assert.ok(!fs.existsSync(fileOf('idea-stray', 'ideas')));
  });

  await check('a broken file is a problem, the last good version stays, fixing it clears the problem', async () => {
    const good = fs.readFileSync(fileOf('sec-the-truth', 'secrets'), 'utf8');
    writeRaw('sec-the-truth', 'secrets', '{ "id": "sec-the-truth", ');
    await until('problem', async () => (await state()).problems.length === 1);
    assert.equal((await state()).problems[0].file, 'secrets/sec-the-truth.json');
    assert.ok(await find('sec-the-truth'));
    assert.equal((await call('PATCH', `${api}/entities/sec-the-truth`, { impact: 'x' })).status, 409, 'an unreadable file is never overwritten');
    assert.equal(fs.readFileSync(fileOf('sec-the-truth', 'secrets'), 'utf8'), '{ "id": "sec-the-truth", ');
    writeRaw('sec-the-truth', 'secrets', good);
    await until('problem cleared', async () => (await state()).problems.length === 0);
    assert.ok(events.some((e) => e.type === 'problems' && e.problems.length === 1));
    assert.equal(await mark('sec-the-truth'), undefined);
  });

  await check('truncate-then-write is seen as one edit and never as a problem', async () => {
    const seen = events.length;
    const e = readEntity('clue-torn-page', 'clues');
    writeRaw('clue-torn-page', 'clues', '');
    await sleep(180);
    writeRaw('clue-torn-page', 'clues', { ...e, firstReading: 'A shopping list' });
    await until('edit', async () => (await find('clue-torn-page'))?.firstReading);
    await settle();
    assert.ok(!events.slice(seen).some((x) => x.type === 'problems'));
    assert.equal(events.slice(seen).filter((x) => x.type === 'activity' && x.entry.id === 'clue-torn-page').length, 1);
  });

  await check('files with the wrong id, type or folder are reported', async () => {
    writeRaw('loc-a', 'locations', { id: 'loc-b', type: 'locations', name: 'A' });
    writeRaw('char-a', 'character', { id: 'char-a', type: 'characters', name: 'A' });
    await until('two problems', async () => (await state()).problems.length === 2);
    fs.rmSync(fileOf('loc-a', 'locations'));
    fs.rmSync(path.join(info.dir, 'character'), { recursive: true });
    await until('no problems', async () => (await state()).problems.length === 0);
  });

  await check('an API write does not lose an outside edit made just before it', async () => {
    const e = readEntity('beat-the-opening', 'beats');
    writeRaw('beat-the-opening', 'beats', { ...e, tone: 'Uneasy' });
    const patched = await ok<Entity>('PATCH', `${api}/entities/beat-the-opening`, { playerGoal: 'Get inside' });
    assert.deepEqual([patched.tone, patched.playerGoal], ['Uneasy', 'Get inside']);
    await settle();
    assert.deepEqual((await historyOf('beat-the-opening')).slice(0, 2).map((h) => [h.by, h.fields]), [['user', ['playerGoal']], ['agent', ['tone']]]);
    await ok('POST', `${api}/review/accept`, { ids: 'all' });
  });

  await check('history list and restore', async () => {
    await ok('PATCH', `${api}/entities/beat-the-opening`, { tone: 'Bright' });
    const [latest] = await historyOf('beat-the-opening');
    assert.deepEqual([latest.before?.tone, latest.after?.tone, latest.fields], ['Uneasy', 'Bright', ['tone']]);
    const restored = await ok<Entity>('POST', `${api}/history/restore`, { id: 'beat-the-opening', entryId: latest.entryId });
    assert.equal(restored.tone, 'Uneasy');
    assert.equal((await historyOf('beat-the-opening'))[0].op, 'restore');
    assert.equal((await call('POST', `${api}/history/restore`, { id: 'beat-the-opening', entryId: 'nope' })).status, 404);
  });

  await check('project settings: patch, outside edit, history', async () => {
    const p = await ok<Project>('PATCH', `${api}/project`, { premise: 'A city that remembers.', pillars: [{ name: 'Doubt', text: 'Trust nobody.' }] });
    assert.equal(p.title, 'Test Störy: One');
    fs.writeFileSync(path.join(info.dir, 'project.json'), JSON.stringify({ ...p, tone: 'Noir' }));
    await until('project event', () => events.some((e) => e.type === 'project' && e.project.tone === 'Noir' && e.by === 'agent'));
    assert.equal((await call('PATCH', `${api}/project`, { title: null })).status, 400);
    assert.equal((await historyOf('project')).length, 2);
  });

  await check('media upload and download', async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3, 250]);
    const upload = (name: string, body: Buffer): Promise<Response> =>
      fetch(`${ORIGIN}${api}/media`, { method: 'POST', body: new Uint8Array(body), headers: { 'x-filename': encodeURIComponent(name) } });
    const { src } = await (await upload('Föggy Street.PNG', bytes)).json() as { src: string };
    assert.match(src, /^media\/foggy-street-[0-9a-f]{8}\.png$/);
    assert.equal(((await (await upload('other.png', bytes)).json()) as { src: string }).src, src, 'same content is stored once');
    const res = await fetch(`${ORIGIN}/media/${slug}/${src.slice(6)}`);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), bytes);
    const part = await fetch(`${ORIGIN}/media/${slug}/${src.slice(6)}`, { headers: { range: 'bytes=2-3' } });
    assert.deepEqual([part.status, Buffer.from(await part.arrayBuffer())], [206, bytes.subarray(2, 4)]);
    assert.equal((await upload('evil.exe', bytes)).status, 415);
  });

  await check('snapshots', async () => {
    const s = await ok<SnapshotInfo>('POST', `${api}/snapshots`, { label: 'Before the Rewrite' });
    assert.match(s.name, /^\d{4}-\d\d-\d\d_\d{6}_before-the-rewrite$/);
    const dir = path.join(info.dir, '.badger', 'snapshots', s.name);
    assert.ok(fs.existsSync(path.join(dir, 'project.json')) && fs.existsSync(path.join(dir, 'beats', 'beat-the-opening.json')));
    assert.ok(!fs.existsSync(path.join(dir, 'media')) && !fs.existsSync(path.join(dir, '.badger')));
    assert.deepEqual((await ok<SnapshotInfo[]>('GET', `${api}/snapshots`))[0], s);
  });

  await check('export file', async () => {
    const { path: file } = await ok<{ path: string }>('POST', `${api}/exports`, { filename: '../../escape.md', content: '# Hi\n' });
    assert.equal(file, path.join(info.dir, 'exports', 'escape.md'));
    assert.equal(fs.readFileSync(file, 'utf8'), '# Hi\n');
  });

  await check('path traversal and foreign origins are refused', async () => {
    fs.writeFileSync(path.join(projectsDir, 'outside.png'), 'secret');
    const outside = [
      `/media/${slug}/../../outside.png`, `/media/${slug}/..%2f..%2foutside.png`, `/media/${slug}/..%5c..%5coutside.png`,
      `/media/..%2f${slug}/outside.png`, `/media/%2e%2e/outside.png`, `/api/p/..%2f..%2f/state`, `/api/p/%2e%2e/state`, `/api/p/${slug}/history?id=..%2f..%2fproject`,
    ];
    for (const p of outside) {
      const { status, body } = await rawGet(p);
      assert.ok(status >= 400 && status < 500 && !body.includes('secret'), `${p} -> ${status}`);
    }
    for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/package.json', '/..%5cpackage.json']) {
      assert.ok(!(await rawGet(p)).body.includes('"dependencies"'), p);
    }
    assert.ok((await call('PATCH', `${api}/entities/${encodeURIComponent('../project')}`, { title: 'x' })).status >= 400);
    assert.equal((await rawGet('/api/projects', { host: 'evil.example' })).status, 403);
    assert.equal((await rawGet('/api/projects', { origin: 'https://evil.example' })).status, 403);
    assert.equal((await rawGet('/api/projects', { origin: 'http://localhost:5173' })).status, 200);
  });

  await check('static files: SPA fallback, caching, reload event after a build', async () => {
    assert.equal((await rawGet('/')).status, 503);
    fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(distDir, 'assets', 'app-1.js'), 'let x');
    fs.writeFileSync(path.join(distDir, 'index.html'), '<title>built</title>');
    await until('reload event', () => events.some((e) => e.type === 'reload'));
    const page = await fetch(`${ORIGIN}/some/deep/link`);
    assert.deepEqual([page.status, page.headers.get('cache-control'), await page.text()], [200, 'no-cache', '<title>built</title>']);
    const js = await fetch(`${ORIGIN}/assets/app-1.js`);
    assert.match(js.headers.get('content-type')!, /javascript/);
    assert.match(js.headers.get('cache-control')!, /max-age=31536000/);
    assert.equal((await fetch(`${ORIGIN}/api/nope`)).status, 404);
    // A file that is not there is not answered with the page: an icon asked for must not come back as HTML.
    for (const missing of ['/favicon.ico', '/missing.png', '/assets/gone.js']) assert.equal((await fetch(`${ORIGIN}${missing}`)).status, 404, missing);
    fs.writeFileSync(path.join(distDir, 'favicon.ico'), 'icon');
    const icon = await fetch(`${ORIGIN}/favicon.ico?v=2`);
    assert.deepEqual([icon.status, await icon.text()], [200, 'icon']);
  });

  // ───────────── CLI, with the server running ─────────────

  /** Runs one CLI change and asserts the server noticed it exactly once. */
  async function noticedOnce(id: string, args: string[], expected: { op: ActivityEntry['op']; by: string }, stdin?: string): Promise<string> {
    const [from, logged, past] = [events.length, (await activityOf(id)).length, (await historyOf(id)).length];
    const out = await badgerOk(args, stdin);
    const fresh = (type: ServerEvent['type']): ServerEvent[] => events.slice(from).filter((e) =>
      e.type === type && ((e.type === 'entity' && (e.op === 'upsert' ? e.entity.id : e.id) === id) || (e.type === 'activity' && e.entry.id === id)));
    await until(`event for ${args.join(' ')}`, () => fresh('entity').length > 0 && fresh('activity').length > 0);
    await settle();
    assert.equal(fresh('entity').length, 1, 'one entity event');
    assert.equal(fresh('activity').length, 1, 'one activity event');
    const [entity] = fresh('entity');
    assert.equal(entity.type === 'entity' && entity.by, expected.by);
    const activity = await activityOf(id);
    assert.equal(activity.length, logged + 1, 'one activity entry');
    assert.deepEqual([activity[0].op, activity[0].by], [expected.op, expected.by]);
    assert.equal((await historyOf(id)).length, past + 1, 'one history entry');
    return out;
  }

  await check('badger new', async () => {
    const out = await noticedOnce('char-mara-voss', ['new', 'characters', '--name', 'Mara Voss', 'role=witness', 'tags=docks,night', 'want=1984', '--as', 'tester'], { op: 'create', by: 'agent:tester' });
    assert.match(out, /created char-mara-voss/);
    const e = readEntity('char-mara-voss', 'characters');
    assert.deepEqual([e.role, e.tags, e.want, e.updatedBy], ['witness', ['docks', 'night'], '1984', 'agent:tester']);
    assert.equal((await mark('char-mara-voss'))?.kind, 'created');
  });

  await check('badger set: values, append, remove, null, stdin, file', async () => {
    await badgerOk(['get', 'beat-the-opening']); // the author changed its tone, so a change to that needs a read
    await noticedOnce('beat-the-opening', ['set', 'beat-the-opening', 'characters+=char-mara-voss', 'next+=beat-later', 'tone=null'], { op: 'update', by: 'agent' });
    let e = (await find('beat-the-opening'))!;
    assert.deepEqual([e.characters, e.next, e.tone], [['char-mara-voss'], [{ to: 'beat-later' }], undefined]);
    assert.deepEqual([...(await mark('beat-the-opening'))!.fields].sort(), ['characters', 'next', 'tone']);
    await noticedOnce('beat-the-opening', ['set', 'beat-the-opening', 'next-=beat-later', '--stdin'], { op: 'update', by: 'agent' }, '{ "body": "Rain. [[char-mara-voss]] waits." }');
    e = (await find('beat-the-opening'))!;
    assert.deepEqual([e.next, e.body], [undefined, 'Rain. [[char-mara-voss]] waits.']);
    const patchFile = path.join(projectsDir, 'patch.json');
    fs.writeFileSync(patchFile, '\ufeff{ "rationale": { "seed": "She saw it", "chain": [ { "kind": "because", "text": "She works nights" } ] } }');
    await noticedOnce('char-mara-voss', ['set', 'char-mara-voss', '--file', patchFile], { op: 'update', by: 'agent' });
    const bad = await badger(['set', 'char-mara-voss', 'oops']);
    assert.equal(bad.code, 2);
    assert.match(bad.err, /--file patch\.json/);
    assert.equal((await badger(['set', 'char-mara-voss', 'relationships=nope'])).code, 1);
  });

  await check('badger link, note, rm', async () => {
    await noticedOnce('char-mara-voss', ['link', 'char-mara-voss', 'is afraid of', 'char-captain', '--note', 'since the fire'], { op: 'update', by: 'agent' });
    await noticedOnce('char-mara-voss', ['note', 'char-mara-voss', 'Why stay?', '--kind', 'question'], { op: 'update', by: 'agent' });
    const e = (await find('char-mara-voss'))!;
    assert.deepEqual([e.links, e.notes?.[0].kind, e.notes?.[0].text], [[{ to: 'char-captain', rel: 'is afraid of', note: 'since the fire' }], 'question', 'Why stay?']);
    await badgerOk(['get', 'loc-dock']);
    await noticedOnce('loc-dock', ['rm', 'loc-dock'], { op: 'delete', by: 'agent' });
    assert.equal((await mark('loc-dock'))?.kind, 'deleted');
  });

  await check('badger picture copies the file into the project and adds it to the entry', async () => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'badger-capture-'));
    const file = path.join(outside, 'Harbour View.png');
    fs.writeFileSync(file, Buffer.from('not really a png, but bytes are bytes'));
    const second = path.join(outside, 'second.jpg');
    fs.writeFileSync(second, Buffer.from('another picture'));
    const saved = (): Entity => JSON.parse(fs.readFileSync(path.join(info.dir, 'characters', 'char-mara-voss.json'), 'utf8')) as Entity;
    const said = await badgerOk(['picture', 'char-mara-voss', file, '--caption', 'From the pier']);
    const src = /added (media\/harbour-view-[0-9a-f]{8}\.png) to char-mara-voss/.exec(said)?.[1];
    assert.ok(src, said);
    assert.ok(fs.existsSync(path.join(info.dir, src)), 'the file is inside the project');
    assert.deepEqual(saved().images, [{ src, caption: 'From the pier' }]);
    // The same file again is stored once and listed once. --main puts a picture first.
    await badgerOk(['picture', 'char-mara-voss', file, '--caption', 'From the pier']);
    await badgerOk(['picture', 'char-mara-voss', second, '--main']);
    const images = saved().images!;
    assert.deepEqual([images.length, images[1]], [2, { src, caption: 'From the pier' }]);
    assert.match(images[0].src, /^media\/second-[0-9a-f]{8}\.jpg$/);
    assert.ok(!JSON.stringify(images).includes(outside.replace(/\\/g, '/')) && !JSON.stringify(images).includes('badger-capture-'), 'no path outside the project');
    for (const bad of [['picture', 'char-mara-voss', path.join(outside, 'missing.png')], ['picture', 'char-mara-voss', path.join(outside, 'notes.txt')], ['picture', 'char-nobody', file]]) {
      assert.notEqual((await badger(bad)).code, 0, bad.join(' '));
    }
    fs.rmSync(outside, { recursive: true, force: true });
  });

  await check('task label: --task, BADGER_TASK, the header, and changes without one', async () => {
    const id = 'idea-task';
    const latest = async (): Promise<ActivityEntry> => (await activityOf(id))[0];
    const agent = async (args: string[], env?: Record<string, string>): Promise<void> => {
      const r = await badger(args, undefined, env);
      assert.equal(r.code, 0, r.err);
      await settle(); // the server notices it a moment later
    };
    await agent(['new', 'ideas', '--name', 'Task', '--as', 'tester', '--task', '  Sort out\n the "middle": 100% '], { BADGER_TASK: 'From the environment' });
    const text = 'Sort out the "middle": 100%';
    assert.deepEqual([(await mark(id))?.task, (await latest()).task, (await historyOf(id))[0].task], [text, text, text]);
    assert.match(await badgerOk(['status']), /idea-task · created · by agent:tester · task: Sort out the "middle": 100% · /);

    await ok('PATCH', `${api}/entities/${id}`, { summary: 'Mine' }, { 'x-badger-task': 'Not an agent' });
    assert.ok(!('task' in await latest()), 'the user has no task');
    assert.deepEqual([(await mark(id))?.task, (await mark(id))?.by], [text, 'agent:tester'], 'a user change leaves the label alone');

    await agent(['set', id, 'summary=Theirs', '--force'], { BADGER_TASK: 'From the environment' });
    assert.deepEqual([(await mark(id))?.task, (await latest()).task], ['From the environment', 'From the environment']);
    await ok('PATCH', `${api}/entities/${id}`, { summary: 'Over HTTP' }, { 'x-badger-actor': 'agent:web', 'x-badger-task': Buffer.from(`Épilogue, ${'x'.repeat(200)}`).toString('latin1') });
    assert.equal((await mark(id))?.task, `Épilogue, ${'x'.repeat(110)}`);

    writeRaw(id, 'ideas', { ...readEntity(id, 'ideas'), summary: 'By hand', updatedBy: 'agent:tester' });
    await until('direct edit', async () => (await latest()).by === 'agent:tester');
    assert.ok(!('task' in (await mark(id))!) && !('task' in await latest()), 'a direct edit has no task');
    await agent(['rm', id, '--task', 'Clean up', '--force']);
    assert.deepEqual([(await latest()).op, (await latest()).task], ['delete', 'Clean up']);
    assert.equal(await mark(id), undefined, 'created and removed again: nothing to review');

    await ok('PATCH', `${api}/entities/${(await ok<Entity>('POST', `${api}/entities`, { type: 'ideas', name: 'Mine' })).id}`, { body: 'x' }, { 'x-badger-task': 'x' });
    assert.equal(await mark('idea-mine'), undefined);
    await ok('DELETE', `${api}/entities/idea-mine`);
    await settle();
  });

  // ───────────── an agent is not to replace what the author changed since it last read it ─────────────
  // The author works in the app, so over HTTP; 'agent:reader' is the agent unless --as says otherwise.

  const author = async (id: string, patch: Record<string, unknown>): Promise<void> => { await ok('PATCH', `${api}/entities/${id}`, patch); };
  const reader = (args: string[], stdin?: string): Promise<CliResult> => badger(args, stdin, { BADGER_ACTOR: 'reader' });
  const readerOk = async (args: string[]): Promise<void> => { const r = await reader(args); assert.equal(r.code, 0, r.err); };
  const readsFile = path.join(info.dir, '.badger', 'reads.json');

  await check('guard: set is refused, shows the current text and saves nothing; repeated it succeeds', async () => {
    await readerOk(['new', 'beats', '--name', 'Guarded', 'summary=First', 'tone=Calm']);
    const id = 'beat-guarded';
    const file = (): string => fs.readFileSync(fileOf(id, 'beats'), 'utf8');
    const untouched = await reader(['set', id, 'summary=Second']);
    assert.deepEqual([untouched.code, untouched.err], [0, ''], 'an entry the author never touched needs no read');

    await author(id, { summary: 'By the author', body: 'One\n\nTwo', tags: ['a', 'b'] });
    const [before, past] = [file(), (await historyOf(id)).length];
    const refused = await reader(['set', id, 'summary=Mine', 'tone=Tense']);
    assert.deepEqual([refused.code, refused.out], [1, '']);
    assert.equal(refused.err, `Not saved. The author changed summary of ${id} less than a minute ago, and you have not read it since.
It now reads:
  summary: By the author
Run the command again to replace it, or change what you are writing.
`);
    assert.deepEqual([file(), (await historyOf(id)).length], [before, past], 'nothing was saved, tone included');

    await readerOk(['set', id, 'summary=Mine', 'tone=Tense']);
    assert.deepEqual([readEntity(id, 'beats').summary, readEntity(id, 'beats').tone], ['Mine', 'Tense']);

    // Only the summary was shown, so the other fields are still unread.
    const stdin = await reader(['set', id, '--stdin'], '{ "body": "Mine", "tags": ["c"] }');
    assert.equal(stdin.code, 1);
    assert.ok(stdin.err.includes('changed body, tags of beat-guarded') || stdin.err.includes('changed tags, body of beat-guarded'), stdin.err);
    assert.ok(stdin.err.includes('  body:\n    One\n\n    Two\n') && stdin.err.includes('  tags: ["a","b"]\n'), stdin.err);
  });

  await check('guard: a fresh get or export is a read, list and another agent\'s read are not', async () => {
    const id = 'beat-guarded';
    await author(id, { summary: 'Again' });
    for (const args of [['list', 'beats'], ['search', 'Again'], ['refs', id], ['status'], ['get', id, '--as', 'other']]) await readerOk(args);
    await readerOk(['get', id, '--json']);
    await author(id, { summary: 'And again' });
    const stale = await reader(['set', id, 'summary=Mine']);
    assert.equal(stale.code, 1);
    assert.match(stale.err, /ago, after you last read it\.\n/);

    await author(id, { summary: 'Third' });
    await readerOk(['get', id]);
    await readerOk(['set', id, 'summary=After get']);
    await author(id, { summary: 'Fourth' });
    await readerOk(['export', 'beats']);
    await readerOk(['set', id, 'summary=After export']);

    await author(id, { summary: 'Fifth', notes: [{ id: 'n1', text: 'A thought' }] });
    await readerOk(['export', id]);
    assert.equal((await reader(['set', id, 'notes=null'])).code, 1, 'an export without the notes did not show them');
    await readerOk(['export', id, '--notes']);
    await readerOk(['set', id, 'notes=null']);
  });

  await check('guard: other fields, --force, the author, and damaged files', async () => {
    const id = 'beat-guarded';
    await author(id, { summary: 'Sixth' });
    await readerOk(['set', id, 'playerGoal=Get out']); // never changed by the author
    await readerOk(['set', id, 'summary=Forced', '--force']);
    assert.equal(readEntity(id, 'beats').summary, 'Forced');
    await author(id, { summary: 'Seventh' });

    fs.writeFileSync(readsFile, '{ "agent:reader": ');
    assert.equal((await reader(['set', id, 'summary=Mine'])).code, 1, 'an unreadable file counts as nothing read');
    await readerOk(['set', id, 'summary=Mine']);

    await author(id, { summary: 'Eighth' });
    const history = path.join(info.dir, '.badger', 'history', `${id}.jsonl`);
    const kept = fs.readFileSync(history);
    fs.writeFileSync(history, '{"by":"user"}\nnull\n5\n{"by":"user","fields":["summary"]}\n{ cut sho');
    await readerOk(['set', id, 'summary=No usable history']);
    fs.rmSync(history);
    await readerOk(['set', id, 'summary=No history']);
    fs.writeFileSync(history, kept);
    await settle();
  });

  await check('guard: rm, replacing a link, and answering a request', async () => {
    const id = 'beat-guarded';
    await author(id, { summary: 'Keep this', links: [{ to: 'char-captain', rel: 'recalls', note: 'By the author' }] });
    await readerOk(['link', id, 'needs', 'char-captain']);
    await readerOk(['note', id, 'A remark']);
    assert.equal((await reader(['link', id, 'recalls', 'char-captain'])).code, 1, 'this would drop the note on the link');
    const refused = await reader(['rm', id]);
    assert.equal(refused.code, 1);
    assert.match(refused.err, /^Not deleted\. [\s\S]*summary: Keep this/);
    assert.ok(fs.existsSync(fileOf(id, 'beats')));
    await readerOk(['rm', id]);
    assert.ok(!fs.existsSync(fileOf(id, 'beats')));

    const request = await ok<Entity>('POST', `${api}/entities`, { type: 'requests', name: 'Do it', summary: 'Do it', state: 'open' });
    const flag = await ok<Entity>('POST', `${api}/entities`, { type: 'requests', name: 'Look at Mara Voss', state: 'open', targets: ['char-mara-voss', 'char-gone'] });
    const about = 'about: char-mara-voss (Mara Voss), char-gone (no such entry)';
    await readerOk(['requests']); // shows the state and the response
    const listed = await badgerOk(['requests']);
    assert.ok(listed.includes(`${flag.id} · Look at Mara Voss · open\n    ${about}\n`), listed);
    assert.ok((await badgerOk(['status'])).includes(`  ${flag.id} · Look at Mara Voss · ${about}\n`));
    await readerOk(['rm', flag.id, '--force']);
    await readerOk(['set', request.id, 'state=done', 'response=Done']);
    await readerOk(['rm', request.id, '--force']);
    await settle();
  });

  await check('badger activity, and the author in badger status', async () => {
    const id = (await ok<Entity>('POST', `${api}/entities`, { type: 'ideas', name: 'Logged' })).id;
    await readerOk(['set', id, 'summary=Mine', '--task', 'Fill in']);
    const read = async (...args: string[]): Promise<ActivityEntry[]> => JSON.parse(await badgerOk(['activity', '--json', ...args]));
    const byAuthor = await read('--by', 'author', '--limit', '500');
    assert.ok(byAuthor.length > 5 && byAuthor.every((a) => a.by === 'user'));
    assert.equal(byAuthor[0].id, id);
    for (const name of ['reader', 'agent:reader']) assert.ok((await read('--by', name)).every((a) => a.by === 'agent:reader'));
    assert.equal((await read('--by', 'reader'))[0].task, 'Fill in');
    assert.equal((await read('--limit', '2')).length, 2);

    const text = await badgerOk(['activity', '--limit', '2']);
    assert.match(text, /^CHANGES by everyone, newest first: 2 of \d+ .*\n/);
    assert.match(text, /^\d{4}-\d\d-\d\d \d\d:\d\d \(less than a minute ago\) · agent:reader · updated · idea-logged · Logged · fields: summary · task: Fill in\n.* · author · created · idea-logged · Logged · fields: /m);

    // An older line, put at the start of the log as if it had been there all along.
    const log = path.join(info.dir, '.badger', 'activity.jsonl');
    const kept = fs.readFileSync(log, 'utf8');
    const old = { entryId: 'old', at: new Date(Date.now() - 3 * 3600_000).toISOString(), by: 'user', op: 'update', id: 'idea-old', name: 'Old' };
    fs.writeFileSync(log, `${JSON.stringify(old)}\nnull\n${kept}`);
    const has = async (...args: string[]): Promise<boolean> => (await read('--limit', '9999', ...args)).some((a) => a.id === 'idea-old');
    assert.deepEqual([await has(), await has('--since', '4h'), await has('--since', '1d'), await has('--since', '2h'), await has('--since', '30m')], [true, true, true, false, false]);
    assert.equal(await has('--since', new Date(Date.now() - 2 * 3600_000).toISOString()), false);
    assert.match(await badgerOk(['activity', '--by', 'author', '--limit', '9999']), /\(3 hours ago\) · author · updated · idea-old · Old\n/);
    fs.writeFileSync(log, kept);
    assert.equal(await badgerOk(['activity', '--by', 'nobody']), 'No changes by nobody.\n');
    for (const bad of [['--since', 'soon'], ['--limit', '0'], ['--by', '']]) assert.equal((await badger(['activity', ...bad])).code, 2);

    const section = /LATEST CHANGES BY THE AUTHOR .*badger activity --by author\)\n((?:  .*\n)+)/.exec(await badgerOk(['status']));
    assert.equal(section?.[1].trimEnd().split('\n').length, 5);
    assert.match(section![1], /^ {2}\S.* · author · created · idea-logged · Logged/);
    await readerOk(['rm', id, '--force']);
    await settle();
  });

  await check('simultaneous CLI writes all survive', async () => {
    const before = (await historyOf('clue-torn-page')).length;
    await Promise.all(Array.from({ length: 6 }, (_, i) => badgerOk(['note', 'clue-torn-page', `Note ${i}`])));
    await until('six notes', async () => (await find('clue-torn-page'))?.notes?.length === 6);
    await settle();
    assert.equal((await historyOf('clue-torn-page')).length, before + 6);
  });

  await check('badger get, list, search, refs, status, projects', async () => {
    const md = await badgerOk(['get', 'char-mara-voss', '--md']);
    for (const part of ['## Character: Mara Voss', '`char-mara-voss`', '**Story role**: Witness', '**Reasoning**', '- **Because** She works nights', 'Refers to:', '- is afraid of → Captain (`char-captain`)', 'Referenced by:']) assert.ok(md.includes(part), part);
    assert.equal(JSON.parse(await badgerOk(['get', 'char-mara-voss', '--json'])).name, 'Mara Voss');
    assert.match(await badgerOk(['list', 'characters']), /^char-mara-voss · Mara Voss · seed$/m);
    assert.match(await badgerOk(['search', 'WORKS NIGHTS']), /char-mara-voss · rationale\.chain\[0\]\.text · She works nights/);
    assert.match(await badgerOk(['refs', 'sec-the-truth']), /REFERENCED BY: 1[\s\S]*points to · clue-torn-page/);
    assert.match(await badgerOk(['status']), /characters: 2[\s\S]*UNREVIEWED CHANGES: [1-9]/);
    assert.match(await badgerOk(['projects']), /test-story-one/);
    const wrong = await badger(['get', 'char-mara']);
    assert.equal(wrong.code, 1);
    assert.match(wrong.err, /Did you mean char-mara-voss/);
  });

  await check('open fields take any text, closed ones advise against it', async () => {
    const made = await badger(['new', 'factions', '--name', 'Night Guild', 'kind= Trade guild ']);
    assert.equal(made.code, 0);
    assert.doesNotMatch(made.err, /not one of the values/);
    assert.equal(JSON.parse(await badgerOk(['get', 'fac-night-guild', '--json'])).kind, 'Trade guild');
    assert.match(await badgerOk(['get', 'fac-night-guild']), /\*\*Kind\*\*: Trade guild/);
    await badgerOk(['new', 'factions', '--name', 'Day Guild', 'kind=trade GUILD']);
    assert.equal(JSON.parse(await badgerOk(['get', 'fac-day-guild', '--json'])).kind, 'Trade guild');
    await badgerOk(['set', 'fac-day-guild', 'kind=Law Enforcement']);
    assert.equal(JSON.parse(await badgerOk(['get', 'fac-day-guild', '--json'])).kind, 'law');
    assert.match((await badger(['new', 'questions', '--name', 'Open?', 'state=maybe'])).err, /"maybe" is not one of the values of state/);
    for (const id of ['fac-night-guild', 'fac-day-guild', 'q-open']) await badgerOk(['rm', id]);
    await settle();
  });

  await check('badger check', async () => {
    assert.equal((await badger(['check'])).code, 0);
    await badgerOk(['set', 'sec-the-truth', 'revealBeat=beat-missing', '--force']);
    const { code, out } = await badger(['check']);
    assert.equal(code, 1);
    assert.match(out, /ERROR · Broken reference \[broken-ref\]\n  .*\(sec-the-truth, beat-missing\)/);
    const issues: CheckIssue[] = JSON.parse((await badger(['check', '--json'])).out);
    assert.ok(issues.some((i) => i.code === 'broken-ref' && i.severity === 'error'));
  });

  await check('badger export and schema', async () => {
    const md = await badgerOk(['export', 'sec-the-truth', '--depth', '1', '--context']);
    for (const part of ['## Project: Test Störy: One', '# Secrets', '## Secret: The Truth', '# Connected entries (condensed)', 'Torn Page (`clue-torn-page`']) assert.ok(md.includes(part), part);
    const out = path.join(projectsDir, 'out', 'all.json');
    await badgerOk(['export', 'all', '--format', 'json', '--out', out]);
    const bundle = JSON.parse(fs.readFileSync(out, 'utf8'));
    assert.equal(bundle.project.title, 'Test Störy: One');
    assert.equal(bundle.entities.length, (await state()).entities.length);
    assert.match(await badgerOk(['schema', 'clues']), /pointsTo \(list of ids → secrets\) — Points to[\s\S]*rationale/);
    const all = await badgerOk(['schema']);
    for (const part of ['beats   ids: beat-<code>', 'requests   ids: req-<code>', 'combinesWith (list of ids → items)', 'suggested values (any text is allowed): corporation']) assert.ok(all.includes(part), part);
  });

  await check('edits made while no server runs are picked up on the next start', async () => {
    const dir = path.join(projectsDir, 'offline');
    fs.mkdirSync(path.join(dir, 'ideas'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'project.json'), '{ "title": "Offline" }');
    const first = new ProjectStore(dir, { watch: false });
    const [kept, gone, same] = ['Kept', 'Gone', 'Same'].map((name) => first.create('ideas', { name }, 'user'));
    first.close();
    fs.writeFileSync(path.join(dir, 'ideas', `${kept.id}.json`), JSON.stringify({ ...kept, body: 'Added offline' }));
    fs.rmSync(path.join(dir, 'ideas', `${gone.id}.json`));
    fs.writeFileSync(path.join(dir, 'ideas', 'idea-new.json'), JSON.stringify({ id: 'idea-new', type: 'ideas', name: 'New' }));
    fs.rmSync(path.join(dir, '.badger', 'state.json')); // history alone is enough to know what changed
    for (let i = 0; i < 2; i++) { // the second time there is nothing new
      const store = new ProjectStore(dir, { watch: false });
      const marks = store.reviewMarks();
      assert.deepEqual(Object.values(marks).map((m) => `${m.id} ${m.kind}`).sort(), [`${gone.id} deleted`, `${kept.id} updated`, 'idea-new created'].sort());
      assert.deepEqual([marks[kept.id].baseline, marks[kept.id].fields], [kept, ['body']]);
      assert.equal(store.activity().length, 6);
      assert.equal(store.history(same.id).length, 1);
      store.close();
    }
  });

  await check('the guard only concerns agents, and status leaves out the author when there is nothing to list', async () => {
    const dir = path.join(projectsDir, 'guarded');
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'project.json'), '{ "title": "Guarded" }');
    const status = async (): Promise<string> => (await badger(['status'], undefined, {}, 'guarded')).out;
    const store = new ProjectStore(dir, { watch: false });
    const made = store.create('ideas', { name: 'By an agent' }, 'agent:reader');
    assert.doesNotMatch(await status(), /BY THE AUTHOR/);
    store.update(made.id, { summary: 'By the author' }, 'user');
    assert.match(await status(), /LATEST CHANGES BY THE AUTHOR/);
    assert.throws(() => store.update(made.id, { summary: 'x' }, 'agent:reader', undefined, { guard: true }), /author changed summary/);
    assert.equal(store.update(made.id, { summary: 'By the author again' }, 'user', undefined, { guard: true }).summary, 'By the author again');
    store.remove(made.id, 'user', undefined, { guard: true });
    store.close();
  });

  // ───────────── merging: the rules are covered by shared/merge.selftest.ts ─────────────

  const post = (type: string, id: string, fields: Record<string, unknown> = {}): Promise<Entity> => ok('POST', `${api}/entities`, { type, id, name: id, ...fields });
  const trashed = (id: string): Entity[] => fs.readdirSync(path.join(info.dir, '.badger', 'trash')).filter((f) => f.startsWith(`${id}__`))
    .map((f) => JSON.parse(fs.readFileSync(path.join(info.dir, '.badger', 'trash', f), 'utf8')));
  /** Every entry and the project without the stamps, to compare before and after. */
  const content = async (): Promise<unknown> => {
    const plain = ({ updatedAt: _at, updatedBy: _by, ...rest }: Entity | Project): unknown => rest;
    const s = await state();
    return { entities: [...s.entities].sort((a, b) => a.id.localeCompare(b.id)).map(plain), project: plain(s.project) };
  };
  const requestsAbout = async (id: string): Promise<Entity[]> => (await state()).entities.filter((e) => e.type === 'requests' && Array.isArray(e.targets) && e.targets.includes(id));
  const setUp = async (n: number): Promise<[string, string, string]> => {
    const [a, b, x] = [`char-one-${n}`, `char-two-${n}`, `beat-both-${n}`];
    await post('characters', a, { want: 'Rest', summary: 'First' });
    await post('characters', b, { want: 'Work', fear: 'Heights', summary: 'Second', relationships: [{ to: a, rel: 'knows' }] });
    await post('beats', x, { characters: [a, b], body: `[[${b}|Two]] waits`, links: [{ to: b, rel: 'about' }] });
    await post('dialogues', `dlg-both-${n}`, { character: b });
    await post('cases', `case-both-${n}`, { suspects: [{ who: b, motive: 'Money' }] });
    return [a, b, x];
  };
  interface Merged { entities: Entity[]; gone: string[]; project: Project | null; undo: string }

  await check('merge by the author: references moved, no review marks, and undo puts everything back', async () => {
    const [a, b, x] = await setUp(1);
    await readerOk(['set', b, 'need=Sleep']); // an unreviewed change by an agent, whose mark has to survive the undo
    await ok('PATCH', `${api}/project`, { setting: `Where [[${b}]] lives.` });
    await settle();
    const [before, marks, from] = [await content(), (await state()).review, events.length];
    const answer = await ok<Merged>('POST', `${api}/merge`, { stays: a, goes: [b] });
    assert.deepEqual(answer.gone, [b]);
    const [one, beat] = [readEntity(a, 'characters'), readEntity(x, 'beats')];
    assert.deepEqual([one.want, one.fear, one.need, one.body, one.relationships], ['Rest', 'Heights', 'Sleep', 'Second', undefined]);
    assert.deepEqual([one.notes?.[0].author, one.notes?.[0].kind, one.notes?.[0].text], ['user', 'comment', `Merged with ${b} (${b}).\nWants: Work`]);
    assert.deepEqual([beat.characters, beat.body, beat.links], [[a], `[[${a}|Two]] waits`, [{ to: a, rel: 'about' }]]);
    assert.equal(readEntity('dlg-both-1', 'dialogues').character, a);
    assert.deepEqual(readEntity('case-both-1', 'cases').suspects, [{ who: a, motive: 'Money' }]);
    assert.equal((await state()).project.setting, `Where [[${a}]] lives.`);
    assert.ok(!fs.existsSync(fileOf(b, 'characters')));
    assert.equal(trashed(b).at(-1)?.fear, 'Heights');
    const { [b]: _gone, ...otherMarks } = marks;
    assert.deepEqual((await state()).review, otherMarks, 'no new marks');
    assert.deepEqual([(await activityOf(a))[0].op, (await activityOf(b))[0].op, (await activityOf(x))[0].op], ['update', 'delete', 'update']);

    const [request] = await requestsAbout(a);
    assert.deepEqual([request.name, request.state, request.targets, request.createdBy], [`Review the merge of ${b} into ${a}`, 'open', [a], 'user']);
    assert.ok(request.summary?.includes(`- Wants: "Rest" was kept and "Work" from ${b} was not.`) && request.summary.includes('- Summary: '), request.summary);
    assert.ok((await badgerOk(['requests'])).includes(request.id));
    await settle();
    assert.equal(events.slice(from).filter((e) => e.type === 'activity').length, 7, 'each change is noticed once');

    await ok('PATCH', `${api}/entities/${x}`, { tone: 'Quiet' }); // not touched by the merge, so it stays
    await ok('POST', `${api}/merge/undo`, { undo: answer.undo });
    await ok('PATCH', `${api}/entities/${x}`, { tone: null });
    assert.deepEqual(await content(), before);
    assert.deepEqual((await state()).review, marks);
    assert.deepEqual(await requestsAbout(a), []);
    assert.equal((await call('POST', `${api}/merge/undo`, { undo: answer.undo })).status, 404, 'only once');
  });

  await check('merge: an undo that would lose a later edit is refused, nothing conflicting means no request', async () => {
    const [a, b] = ['char-one-1', 'char-two-1'];
    const answer = await ok<Merged>('POST', `${api}/merge`, { stays: a, goes: b, request: false });
    assert.deepEqual(await requestsAbout(a), []);
    await author(a, { fear: 'Edited since' });
    const now = await content();
    const refused = await call('POST', `${api}/merge/undo`, { undo: answer.undo });
    assert.deepEqual([refused.status, refused.data.error], [409, `fear of ${a} was changed after the merge, so nothing was undone`]);
    assert.deepEqual(await content(), now);

    for (const id of ['fac-m1', 'fac-m2', 'fac-m3']) await post('factions', id, id === 'fac-m3' ? { goal: 'Peace' } : {});
    const all = await ok<Merged>('POST', `${api}/merge`, { stays: 'fac-m1', goes: ['fac-m2', 'fac-m3'] });
    assert.deepEqual([all.gone, readEntity('fac-m1', 'factions').goal, await requestsAbout('fac-m1')], [['fac-m2', 'fac-m3'], 'Peace', []]);
    await ok('POST', `${api}/merge/undo`, { undo: all.undo });
    assert.ok(await find('fac-m2') && await find('fac-m3'));
  });

  await check('merge: refused across collections, and nothing is written when one file cannot be', async () => {
    const [a, b, x] = await setUp(2);
    const before = await content();
    for (const [stays, goes, status] of [[a, 'fac-m1', 400], [a, a, 400], [a, 'char-nobody', 404], ['nonsense', a, 400]] as const) {
      assert.equal((await call('POST', `${api}/merge`, { stays, goes })).status, status, `${stays} ${goes}`);
    }
    assert.match((await badger(['merge', a, 'fac-m1'])).err, /Only entries of the same collection can be merged/);
    assert.equal((await badger(['merge', a])).code, 2);
    const good = fs.readFileSync(fileOf(x, 'beats'), 'utf8');
    writeRaw(x, 'beats', '{ "id": ');
    assert.equal((await call('POST', `${api}/merge`, { stays: a, goes: b })).status, 409);
    writeRaw(x, 'beats', good);
    await until('problem cleared', async () => (await state()).problems.length === 0);
    assert.deepEqual(await content(), before);
    // A folder in the way of the trash makes the last step fail, after the other files were written.
    const trash = path.join(info.dir, '.badger', 'trash');
    fs.renameSync(trash, `${trash}-aside`);
    fs.writeFileSync(trash, '');
    const local = new ProjectStore(info.dir, { watch: false });
    assert.throws(() => local.merge(a, [b], 'user'), /EEXIST/);
    local.close();
    fs.rmSync(trash);
    fs.renameSync(`${trash}-aside`, trash);
    await settle();
    assert.deepEqual(await content(), before);
  });

  await check('badger merge: dry run, guard, --force, --no-request, one task in Review', async () => {
    const [a, b, x] = ['char-one-2', 'char-two-2', 'beat-both-2'];
    const before = await content();
    const dry = await reader(['merge', a, b, '--dry-run']);
    assert.equal(dry.code, 0, dry.err);
    for (const part of ['DRY RUN: nothing was changed.', `stays: ${a}`, `goes to the trash: ${b}`, `filled from ${b}: fear`, '  Wants: Work\n', `re-pointed to ${a}: `, x, 'TO REVIEW', '  Wants: "Rest" was kept']) assert.ok(dry.out.includes(part), `${part}\n${dry.out}`);
    assert.doesNotMatch(dry.out, /request to review/);
    await settle();
    assert.deepEqual(await content(), before);

    const refused = await reader(['merge', a, b]); // the author wrote both
    assert.deepEqual([refused.code, refused.out], [1, '']);
    assert.match(refused.err, /^Not merged\. The author changed [\s\S]*want: Rest[\s\S]*The author changed [\s\S]*want: Work[\s\S]*Run the command again to merge the entries\.\n$/);
    assert.deepEqual(await content(), before);

    await author(a, { want: 'Changed' });
    assert.equal((await reader(['merge', a, b])).code, 1);
    await author(b, { want: 'Changed too' });
    const forced = await reader(['merge', a, b, '--force', '--task', 'Join the two']);
    assert.equal(forced.code, 0, forced.err);
    const [request] = await until('the request', async () => { const list = await requestsAbout(a); return list.length > 0 && list; });
    assert.ok(forced.out.includes(`request to review this: ${request.id}`), forced.out);
    await settle();
    const { review } = await state();
    for (const [id, kind] of [[a, 'updated'], [b, 'deleted'], [x, 'updated'], ['dlg-both-2', 'updated'], [request.id, 'created']]) {
      assert.deepEqual([review[id]?.kind, review[id]?.by, review[id]?.task], [kind, 'agent:reader', 'Join the two'], id);
    }

    const [c, d] = await setUp(3);
    await readerOk(['get', c]);
    await readerOk(['get', d]);
    const quiet = await reader(['merge', c, d, '--no-request']); // both were read
    assert.equal(quiet.code, 0, quiet.err);
    assert.match(quiet.out, /TO REVIEW/);
    assert.doesNotMatch(quiet.out, /request to review/);
    await settle();
    assert.deepEqual(await requestsAbout(c), []);
  });

  stop();
}

/**
 * The sign that an agent is at work: the heartbeat a command leaves, and what the server makes of it together with
 * the agent's own session log. The logs here are made up, in a folder of their own; the real ones are never looked at.
 */
async function checkPresence(): Promise<void> {
  const info = await ok<ProjectInfo>('POST', '/api/projects', { title: 'Agents at work' });
  const api = `/api/p/${info.slug}`;
  const beatsDir = path.join(info.dir, '.badger', 'presence');
  const present = async (): Promise<AgentPresence[]> => (await ok<BadgerState>('GET', `${api}/state`)).presence ?? [];
  const untilPresent = (what: string, test: (agents: AgentPresence[]) => boolean): Promise<AgentPresence[]> =>
    until(what, async () => { const agents = await present(); return test(agents) && agents; });
  // The self-test may itself be run by an agent, whose shell names its session.
  const noAgent = { CLAUDECODE: '', CLAUDE_CODE_SESSION_ID: '', CLAUDE_PID: '', AI_AGENT: '', CODEX_SESSION_ID: '', CODEX_THREAD_ID: '', CODEX_SANDBOX: '', CODEX_VERSION: '' };
  const run = async (args: string[], env: Record<string, string>): Promise<void> => {
    const r = await badger(args, undefined, { ...noAgent, ...env }, info.slug);
    assert.equal(r.code, 0, r.err);
  };
  const claude = { CLAUDECODE: '1', CLAUDE_CODE_SESSION_ID: 'session-one', CLAUDE_PID: String(process.pid), BADGER_ACTOR: 'writer' };
  const beatFile = path.join(beatsDir, 'claude-session-one.json');
  const minutesAgo = (n: number): Date => new Date(Date.now() - n * 60_000);
  /** Makes a heartbeat look as if its command ran earlier. */
  const age = (file: string, minutes: number, more: Record<string, unknown> = {}): void =>
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), at: minutesAgo(minutes).toISOString(), ...more }));
  const touch = (file: string, minutes: number): void => fs.utimesSync(file, minutesAgo(minutes), minutesAgo(minutes));
  const write = (file: string, text: string): string => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
  const clear = async (): Promise<void> => {
    fs.rmSync(beatsDir, { recursive: true, force: true });
    await untilPresent('nobody at work', (agents) => agents.length === 0);
  };

  // The session's log is there before its first command, as it is for a real agent.
  const claudeLog = write(path.join(agentHomes.claude, 'projects', 'some-folder', 'session-one.jsonl'), '{}\n');
  const helperLog = (id: string, meta: Record<string, unknown>): string => {
    write(path.join(agentHomes.claude, 'projects', 'some-folder', 'session-one', 'subagents', `agent-${id}.meta.json`), JSON.stringify(meta));
    return write(path.join(agentHomes.claude, 'projects', 'some-folder', 'session-one', 'subagents', `agent-${id}.jsonl`), '{}\n');
  };

  const { events, stop } = await listen(info.slug);
  const announced = (): AgentPresence[][] => events.flatMap((e) => (e.type === 'presence' ? [e.agents] : []));

  await check('presence: a command leaves a heartbeat, and the agent is listed as working', async () => {
    assert.deepEqual(await present(), []);
    await run(['new', 'characters', '--name', 'Ada', '--task', 'Give Ada a past'], claude);
    const [agent] = await untilPresent('the agent', (agents) => agents.length === 1);
    assert.deepEqual({ ...agent, key: '', at: '' }, { key: '', name: 'writer', kind: 'claude', state: 'working', task: 'Give Ada a past', last: 'Added Ada', entry: 'char-ada', at: '', subagents: [] });
    const beat = JSON.parse(fs.readFileSync(beatFile, 'utf8'));
    assert.deepEqual([beat.actor, beat.cmd, beat.id, beat.name, beat.ok, beat.kind, beat.session, beat.pid], ['agent:writer', 'new', 'char-ada', 'Ada', true, 'claude', 'session-one', process.pid]);
    assert.deepEqual(fs.readdirSync(beatsDir), ['claude-session-one.json']);
    await until('the announcement', () => announced().at(-1)?.[0]?.last === 'Added Ada');
  });

  await check('presence: reading counts too, keeps the task, and leaves no change, history or mark', async () => {
    await ok('POST', `${api}/review/accept`, { ids: 'all' });
    const bookkeeping = (): string[] => ['activity.jsonl', 'state.json', 'review.json', path.join('history', 'char-ada.jsonl')].map((f) => fs.readFileSync(path.join(info.dir, '.badger', f), 'utf8'));
    const before = bookkeeping();
    const said: string[] = [];
    for (const [args, last] of [[['get', 'char-ada'], 'Read Ada'], [['list', 'characters'], 'Listed the characters'], [['export', 'all'], 'Read Ada'], [['status'], 'Read the state of the project']] as [string[], string][]) {
      await run(args, claude);
      const [agent] = await untilPresent(last, (agents) => agents[0]?.last === last);
      assert.deepEqual([agent.task, agent.state], ['Give Ada a past', 'working']);
      said.push(last);
    }
    const refused = await badger(['set', 'char-nobody', 'summary=x'], undefined, { ...noAgent, ...claude }, info.slug);
    assert.equal(refused.code, 1);
    await untilPresent('the failed command', (agents) => agents[0]?.last === 'Tried to change an entry, and nothing was saved');
    await settle();
    assert.deepEqual(bookkeeping(), before);
    const s = await ok<BadgerState>('GET', `${api}/state`);
    assert.deepEqual([s.review, s.problems, s.entities.map((e) => e.id)], [{}, [], ['char-ada']]);
    const exported = await badger(['export', 'all', '--format', 'json', '--notes', '--context'], undefined, { ...noAgent, ...claude }, info.slug);
    assert.doesNotMatch(exported.out, /session-one|presence|heartbeat/);
    // A project kept under version control: its .git folder is not copied into a snapshot.
    fs.mkdirSync(path.join(info.dir, '.git'));
    fs.writeFileSync(path.join(info.dir, '.git', 'HEAD'), 'ref: refs/heads/main\n');
    const snap = await ok<SnapshotInfo>('POST', `${api}/snapshots`, {});
    assert.deepEqual(fs.readdirSync(path.join(info.dir, '.badger', 'snapshots', snap.name)).sort(), ['AGENTS.md', 'CLAUDE.md', 'GUIDE.md', 'SCHEMA.md', 'characters', 'project.json']);
    assert.ok(announced().length <= said.length + 3, 'one announcement per change, not one per look');
  });

  await check('presence: the session log keeps the agent working between commands and names its subagents', async () => {
    const helper = helperLog('a1', { agentType: 'general-purpose', description: 'Check the dates' });
    helperLog('b2', { agentType: 'general-purpose', description: 'Done already', finished: true });
    age(beatFile, 3); // the command is no longer recent; the log is
    const [working] = await untilPresent('work seen in the log', (agents) => agents[0]?.subagents.length === 1);
    assert.deepEqual([working.state, working.subagents, working.idleSince], ['working', [{ description: 'Check the dates', working: true }], undefined]);

    touch(claudeLog, 2);
    await settle();
    assert.equal((await present())[0]?.state, 'working', 'its subagent is still writing');
    touch(helper, 2);
    const [idle] = await untilPresent('idle', (agents) => agents[0]?.state === 'idle');
    assert.deepEqual(idle.subagents, [{ description: 'Check the dates', working: false }]);
    assert.ok(Math.abs(Date.parse(idle.idleSince!) - minutesAgo(2).getTime()) < 5000, idle.idleSince);

    touch(claudeLog, 0);
    await untilPresent('working again', (agents) => agents[0]?.state === 'working');
  });

  await check('presence: in the middle of a step the agent stays working however still its log is, and stops when its turn ends', async () => {
    const said = (type: string, stop: string | null, more = ''): string => `${JSON.stringify({ type, message: { role: type, stop_reason: stop, content: [] } })}\n${more}`;
    const bookkeeping = `${JSON.stringify({ type: 'some-bookkeeping' })}\n`;
    touch(path.join(path.dirname(claudeLog), 'session-one', 'subagents', 'agent-a1.jsonl'), 6);
    // The model called a tool four minutes ago and nothing has been written since: the tool is still running.
    fs.writeFileSync(claudeLog, said('assistant', 'tool_use', bookkeeping));
    touch(claudeLog, 4);
    age(beatFile, 4);
    await settle();
    assert.equal((await present())[0]?.state, 'working', 'a tool is running');
    // The same after a message from the user that the model has not answered yet.
    fs.writeFileSync(claudeLog, said('assistant', 'end_turn', said('user', null, bookkeeping)));
    touch(claudeLog, 4);
    await settle();
    assert.equal((await present())[0]?.state, 'working', 'the model is thinking');
    // The model ended its turn: it is not working, though the log was written a moment ago.
    fs.writeFileSync(claudeLog, said('user', null, said('assistant', 'end_turn', bookkeeping)));
    touch(claudeLog, 0);
    age(beatFile, 1);
    await untilPresent('turn ended', (agents) => agents[0]?.state === 'idle');
    // A log that says nothing either way goes by its age, as before.
    fs.writeFileSync(claudeLog, '{}\n');
    touch(claudeLog, 0);
    age(beatFile, 0);
    await untilPresent('working again', (agents) => agents[0]?.state === 'working');
  });

  await check('presence: "done" makes the agent idle at once, and its next command makes it work again', async () => {
    await run(['done'], claude);
    const [idle] = await untilPresent('finished', (agents) => agents[0]?.state === 'idle');
    assert.equal(idle.last, 'Finished');
    touch(claudeLog, 0);   // the session goes on with other work: that does not count for this project
    await settle();
    assert.equal((await present())[0]?.state, 'idle');
    await run(['status'], claude);
    await untilPresent('working again', (agents) => agents[0]?.state === 'working');
  });

  await check('presence: an agent goes off the list when it falls silent, moves on to other work, or its process ends', async () => {
    touch(claudeLog, 6);
    touch(path.join(path.dirname(claudeLog), 'session-one', 'subagents', 'agent-a1.jsonl'), 6);
    age(beatFile, 6);
    await untilPresent('silent for too long', (agents) => agents.length === 0);

    touch(claudeLog, 0);
    await untilPresent('back', (agents) => agents.length === 1);
    age(beatFile, 11); // its log is still written, but its last command on this project is long ago
    await untilPresent('moved on', (agents) => agents.length === 0);

    age(beatFile, 0);
    await untilPresent('back again', (agents) => agents.length === 1);
    const gone = spawn(process.execPath, ['-e', '']);
    await new Promise((resolve) => gone.on('close', resolve));
    age(beatFile, 0, { pid: gone.pid });
    await untilPresent('process ended', (agents) => agents.length === 0);
    await clear();
  });

  await check('presence: Codex is told by its session and thread, lists its subagents, and stops with its turn', async () => {
    const day = path.join(agentHomes.codex, 'sessions', '2099', '01', '02');
    const thread = (id: string, payload: Record<string, unknown>): string =>
      write(path.join(day, `rollout-2099-01-02T00-00-00-${id}.jsonl`), `${JSON.stringify({ type: 'session_meta', payload: { id, session_id: 'thread-root', cwd: path.join(projectsDir, 'elsewhere'), ...payload } })}\n{"type":"event_msg","payload":{"type":"task_started"}}\n`);
    const root = thread('thread-root', { source: 'cli', thread_source: 'user' });
    const sub = thread('thread-sub', { thread_source: 'subagent', source: { subagent: { thread_spawn: { parent_thread_id: 'thread-root', depth: 1, agent_nickname: 'Scout', agent_role: null } } } });
    thread('thread-review', { thread_source: 'guardian_review', source: { subagent: { other: 'guardian' } } });
    thread('thread-stranger', { session_id: 'thread-stranger', source: 'cli', thread_source: 'user' });

    await run(['list', 'characters', '--as', 'codex'], { CODEX_SESSION_ID: 'thread-root', CODEX_THREAD_ID: 'thread-sub' });
    const [agent] = await untilPresent('codex', (agents) => agents.length === 1);
    assert.deepEqual({ ...agent, key: '', at: '' }, { key: '', name: 'codex', kind: 'codex', state: 'working', last: 'Listed the characters', at: '', subagents: [{ description: 'Scout', working: true }] });
    const beat = JSON.parse(fs.readFileSync(path.join(beatsDir, 'codex-thread-root.json'), 'utf8'));
    assert.deepEqual([beat.session, beat.thread, beat.pid], ['thread-root', 'thread-sub', undefined]);

    const done = '{"type":"event_msg","payload":{"type":"task_complete"}}\n';
    fs.appendFileSync(sub, done);
    await untilPresent('the subagent has finished', (agents) => agents[0]?.subagents.length === 0);
    fs.appendFileSync(root, done);
    const [idle] = await untilPresent('the turn has ended', (agents) => agents[0]?.state === 'idle');
    assert.ok(idle.idleSince);
    await clear();
  });

  await check('presence: without a session id, the newest log of a session working in the project folder is taken', async () => {
    await run(['status', '--as', 'nobody'], {});
    const [alone] = await untilPresent('an agent without a log', (agents) => agents.length === 1);
    assert.deepEqual([alone.name, alone.kind, alone.state, alone.subagents], ['nobody', 'other', 'working', []]);
    assert.deepEqual(fs.readdirSync(beatsDir), ['by-agent_nobody.json']);
    await clear();

    const folder = path.join(agentHomes.claude, 'projects', info.dir.replace(/[^a-zA-Z0-9]/g, '-'));
    const log = write(path.join(folder, 'session-two.jsonl'), '{}\n');
    write(path.join(folder, 'session-two', 'subagents', 'agent-c3.meta.json'), JSON.stringify({ description: 'Read the lore' }));
    write(path.join(folder, 'session-two', 'subagents', 'agent-c3.jsonl'), '{}\n');
    touch(write(path.join(folder, 'session-old.jsonl'), '{}\n'), 30);
    await run(['status'], {});
    const [found] = await untilPresent('the session in this folder', (agents) => agents[0]?.subagents.length === 1);
    assert.deepEqual([found.name, found.kind, found.subagents], ['Claude', 'claude', [{ description: 'Read the lore', working: true }]]);
    age(path.join(beatsDir, 'by-agent.json'), 3);
    await settle();
    assert.equal((await present())[0]?.state, 'working', 'the log it was traced to is still written');
    touch(log, 3);
    touch(path.join(folder, 'session-two', 'subagents', 'agent-c3.jsonl'), 3);
    await untilPresent('idle', (agents) => agents[0]?.state === 'idle');
    await clear();
  });

  stop();
}

/** The rules in shared/checks.ts, each triggered once by a small broken story. */
/** The instructions agents read: one text in two places, and the author's own file is never lost. */
async function checkGuides(): Promise<void> {
  await check('guides: the root CLAUDE.md carries the current agent guide', () => {
    const root = fs.readFileSync(path.join(APP_ROOT, 'CLAUDE.md'), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(withGuide(root, 'app'), root, 'run "badger guide --write"');
    assert.ok(root.includes(agentGuide('app')));
  });

  await check('ids: a new entry gets a plain code, and recode gives older entries one and moves every reference', async () => {
    const info = await ok<ProjectInfo>('POST', '/api/projects', { title: 'Old ids' });
    const api = `/api/p/${info.slug}`;
    const state = (): Promise<BadgerState> => ok<BadgerState>('GET', `${api}/state`);
    const run = async (args: string[], stdin?: string, env: Record<string, string> = {}): Promise<string> => {
      const r = await badger(args, stdin, env, info.slug);
      assert.equal(r.code, 0, `badger ${args.join(' ')}: ${r.err}`);
      return r.out;
    };
    const CODE = /^[a-z]+-[bcdfghjkmnpqrstvwxz2-9]{5}$/;

    // An older project: ids made from names, and a reference of every kind.
    await run(['new', 'locations', '--name', 'Old Harbour']);
    await run(['new', 'clues', '--name', 'A note', 'foundAt=loc-old-harbour']);
    await run(['new', 'characters', '--name', 'Ada', 'home=loc-old-harbour', '--stdin'],
      JSON.stringify({ body: 'Lives at [[loc-old-harbour]], known as [[loc-old-harbour|the harbour]].', images: [{ src: 'media/char-ada.png' }] }));
    await run(['new', 'beats', '--name', 'Opening', 'locations=loc-old-harbour', 'characters=char-ada']);
    await run(['new', 'dialogues', '--name', 'Talk', '--stdin'], JSON.stringify({ character: 'char-ada', nodes: [{ key: 'n1', prompt: 'Ask', gives: ['clue-a-note'] }] }));
    await run(['link', 'char-ada', 'hides in', 'loc-old-harbour', '--note', 'the cellar of loc-old-harbour']);
    await ok('PATCH', `${api}/project`, { premise: 'It starts at [[loc-old-harbour]].' });
    await ok('POST', `${api}/review/accept`, { ids: ['beat-opening'] });
    await settle();
    const before = await state();
    const issues = async (): Promise<string[]> => (JSON.parse((await badger(['check', '--json'], undefined, {}, info.slug)).out) as CheckIssue[]).map((i) => i.code).sort();
    const issuesBefore = await issues();
    assert.deepEqual(before.entities.map((e) => e.id).sort(), ['beat-opening', 'char-ada', 'clue-a-note', 'dlg-talk', 'loc-old-harbour']);

    // A dry run changes nothing.
    assert.match(await run(['recode', '--dry-run']), /DRY RUN: nothing was changed\. 5 entries would get a new id/);
    assert.ok(fs.existsSync(path.join(info.dir, 'characters', 'char-ada.json')));

    const map = JSON.parse(await run(['recode', '--json'])) as Record<string, string>;
    assert.deepEqual(Object.keys(map).sort(), before.entities.map((e) => e.id).sort());
    for (const now of Object.values(map)) assert.match(now, CODE);
    const [loc, char, clue, beat, dlg] = ['loc-old-harbour', 'char-ada', 'clue-a-note', 'beat-opening', 'dlg-talk'].map((id) => map[id]);
    await settle();

    // The running server shows the same entries under their new ids, with nothing new to review and nothing broken.
    const after = await state();
    assert.deepEqual(after.entities.map((e) => e.id).sort(), Object.values(map).sort());
    assert.deepEqual(after.problems, []);
    assert.deepEqual(Object.keys(after.review).sort(), Object.keys(before.review).map((id) => map[id]).sort());
    assert.ok(!after.review[beat], 'what was accepted stays accepted');
    assert.deepEqual(await issues(), issuesBefore);
    const by = (id: string): Entity => after.entities.find((e) => e.id === id)!;
    assert.deepEqual([by(beat).locations, by(beat).characters, by(clue).foundAt, by(char).home], [[loc], [char], loc, loc]);
    assert.equal(by(char).body, `Lives at [[${loc}]], known as [[${loc}|the harbour]].`);
    assert.deepEqual(by(char).links, [{ to: loc, rel: 'hides in', note: `the cellar of ${loc}` }]);
    assert.deepEqual(by(char).images, [{ src: 'media/char-ada.png' }], 'a file name is left alone');
    assert.deepEqual([by(dlg).character, (by(dlg).nodes as { gives: string[] }[])[0].gives], [char, [clue]]);
    assert.equal(after.project.premise, `It starts at [[${loc}]].`);
    assert.equal(by(char).updatedAt, before.entities.find((e) => e.id === 'char-ada')!.updatedAt, 'the entry itself was not edited');

    // The files and the project's own records moved with them.
    assert.ok(!fs.existsSync(path.join(info.dir, 'characters', 'char-ada.json')) && fs.existsSync(path.join(info.dir, 'characters', `${char}.json`)));
    const historyDir = path.join(info.dir, '.badger', 'history');
    assert.ok(!fs.existsSync(path.join(historyDir, 'char-ada.jsonl')));
    const history = fs.readFileSync(path.join(historyDir, `${char}.jsonl`), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as HistoryEntry);
    assert.deepEqual([history.at(-1)!.id, history.at(-1)!.after?.id], [char, char]);
    assert.ok(!fs.readFileSync(path.join(info.dir, '.badger', 'activity.jsonl'), 'utf8').includes('char-ada'));
    assert.ok((await ok<SnapshotInfo[]>('GET', `${api}/snapshots`)).some((s) => s.label === 'before-new-ids'));

    // An old id is answered with the new one, and the entry can be worked on as before.
    const old = await badger(['get', 'char-ada'], undefined, {}, info.slug);
    assert.notEqual(old.code, 0);
    assert.ok(old.err.includes(`"char-ada" now has the id "${char}"`), old.err);
    await run(['get', char]);
    await run(['set', char, 'want=To leave']);
    await until('the change after new ids', async () => (await state()).review[char]?.fields.includes('want'));
    assert.match(await run(['recode']), /Every id is a plain code already/);

    // From now on a new entry gets a code, whatever it is called.
    const made = await run(['new', 'characters', '--name', 'The year is 1900'], undefined, { BADGER_IDS: '' });
    assert.match(made, /^created char-[bcdfghjkmnpqrstvwxz2-9]{5} /);
  });

  await check('guides: a project folder gets the author\'s file, the generated guide, the schema and a pointer for other agents', async () => {
    const info = await ok<ProjectInfo>('POST', '/api/projects', { title: 'Guided' });
    await ok<BadgerState>('GET', `/api/p/${info.slug}/state`);   // the guides are written when a project is first opened
    const file = (name: string): string => fs.readFileSync(path.join(info.dir, name), 'utf8');
    assert.ok(file('GUIDE.md').includes(agentGuide('project')));
    assert.match(file('CLAUDE.md'), /Read `GUIDE\.md` in this folder/);
    assert.match(file('CLAUDE.md'), /## From the author\n\nNone yet\./);
    assert.match(file('AGENTS.md'), /CLAUDE\.md/);
    assert.match(file('SCHEMA.md'), /^# Data schema/);
    // The author's file and a pointer the author wrote are theirs: writing the guides again leaves both alone.
    fs.writeFileSync(path.join(info.dir, 'CLAUDE.md'), '# Mine\n\nKeep the tone dry.\n');
    fs.writeFileSync(path.join(info.dir, 'AGENTS.md'), 'Mine too.\n');
    fs.writeFileSync(path.join(info.dir, 'GUIDE.md'), 'stale');
    writeProjectGuide(info.dir);
    assert.equal(file('CLAUDE.md'), '# Mine\n\nKeep the tone dry.\n');
    assert.equal(file('AGENTS.md'), 'Mine too.\n');
    assert.ok(file('GUIDE.md').includes(agentGuide('project')), 'the generated guide is brought up to date');
  });

  await check('guides: a CLAUDE.md that still holds the whole old guide is replaced by the short one, keeping what the author wrote', async () => {
    const info = await ok<ProjectInfo>('POST', '/api/projects', { title: 'Guided before' });
    const old = '# How to work on this project\n\nOld text.\n\n## Instructions from the author\n\nNever rename a character.\nAsk before cutting a beat.\n\n## Layout\n\nOld layout.\n';
    fs.writeFileSync(path.join(info.dir, 'CLAUDE.md'), old);
    writeProjectGuide(info.dir);
    const now = fs.readFileSync(path.join(info.dir, 'CLAUDE.md'), 'utf8');
    assert.match(now, /^# Instructions for this project/);
    assert.match(now, /## From the author\n\nNever rename a character\.\nAsk before cutting a beat\.\n$/);
    assert.doesNotMatch(now, /Old layout|Old text/);
    assert.equal(fs.readFileSync(path.join(info.dir, '.badger', 'CLAUDE.before-guide.md'), 'utf8'), old, 'the old file is kept');
    // Once replaced it is the author's and stays as it is.
    writeProjectGuide(info.dir);
    assert.equal(fs.readFileSync(path.join(info.dir, 'CLAUDE.md'), 'utf8'), now);
  });
}

async function checkRules(): Promise<void> {
  const e = (type: Entity['type'], id: string, fields: Record<string, unknown> = {}): Entity => ({ id, type, name: id, status: 'seed', ...fields });
  const story: Entity[] = [
    e('acts', 'act-a', { order: 1 }), e('acts', 'act-b', { order: 2 }),
    e('beats', 'beat-one', { act: 'act-a', order: 1, next: [{ to: 'beat-two' }], body: '[[char-ghost]]', locations: ['loc-room'] }),
    e('beats', 'beat-two', { act: 'act-a', order: 2, next: [{ to: 'beat-one' }], reveals: ['sec-known'], locations: ['char-idle'] }),
    e('beats', 'beat-lost', { act: 'act-b', order: 2, clues: ['clue-late'] }), e('beats', 'beat-loose', { act: 'act-b', order: 1 }), e('beats', 'beat-noact', { weight: 'huge' }),
    e('secrets', 'sec-known'), e('secrets', 'sec-buried'), e('clues', 'clue-late', { pointsTo: ['sec-known'] }), e('clues', 'clue-none'),
    e('items', 'item-key'), e('puzzles', 'puz-a', { requiresPuzzles: ['puz-b'], requiresItems: ['item-key'] }), e('puzzles', 'puz-b', { requiresPuzzles: ['puz-a'], unlocks: ['loc-room'] }), e('items', 'item-idle', { location: 'loc-room' }), e('items', 'item-far', { location: 'loc-empty', usedIn: ['beat-one'] }),
    e('characters', 'char-idle'), e('factions', 'fac-idle', { kind: 'Guild', relations: [{ to: 'char-idle', stance: 'Owes a debt' }, null, 'x'] }), e('factions', 'fac-odd', { kind: ['x'], relations: 'x' }), e('locations', 'loc-house'), e('locations', 'loc-room', { parent: 'loc-house' }), e('locations', 'loc-empty'),
    e('lore', 'lore-a', { contradicts: ['lore-b'], dependsOn: ['lore-cut', 'lore-open'] }), e('lore', 'lore-b', { contradicts: ['lore-a'], status: 'solid' }),
    e('lore', 'lore-cut', { status: 'cut' }), e('lore', 'lore-open', { certainty: 'open' }),
    e('branches', 'br-no', { state: 'rejected' }), e('ideas', 'idea-x', { branches: ['br-no'], name: 'Same', about: ['lore-cut'] }), e('ideas', 'idea-y', { name: 'same ' }),
    e('events', 'evt-late', { year: 2100, causes: ['evt-early'] }), e('events', 'evt-early', { year: 2090 }),
    e('questions', 'q-done', { state: 'decided' }), e('scripts', 'script-x', { beat: 'beat-gone' }),
  ];
  const issues = runChecks(story, { title: 'T' });
  const has = (code: string, ...ids: string[]): void =>
    assert.ok(issues.some((i) => i.code === code && ids.every((id) => i.ids.includes(id))), `${code} ${ids.join(' ')}`);
  await check('every consistency rule fires', async () => {
    const { CHECK_RULES } = await import('../shared/checks.ts');
    assert.deepEqual(Object.keys(CHECK_RULES).filter((code) => !issues.some((i) => i.code === code)), []);
    has('beat-cycle', 'beat-one', 'beat-two');
    has('item-out-of-reach', 'item-far', 'beat-one', 'loc-empty');
    has('clue-after-reveal', 'clue-late', 'sec-known');
    has('puzzle-cycle', 'puz-a', 'puz-b');
    has('beat-unreachable', 'beat-lost');
  });
  await check('consistency rules stay quiet where they should', () => {
    const none = (code: string, id: string): void => assert.ok(!issues.some((i) => i.code === code && i.ids[0] === id), `${code} ${id}`);
    none('beat-unreachable', 'beat-loose');
    none('unknown-option', 'fac-idle');
    none('location-unused', 'loc-house');
    none('secret-no-reveal', 'sec-known');
    assert.equal(issues.filter((i) => i.code === 'lore-contradiction').length, 1);
  });
  await check('choices of an open field: options, then custom values in use', () => {
    const field = (key: string) => COLLECTION_BY_KEY.factions.fields.find((f) => f.key === key)!;
    const index = buildIndex([...story, e('factions', 'fac-more', { kind: 'Academy' }), e('locations', 'loc-odd', { kind: 'Orbit' })]);
    const kinds = optionsIn(field('kind'), index);
    assert.deepEqual(kinds.slice(0, -2), field('kind').options);
    assert.deepEqual(kinds.slice(-2).map((o) => o.label), ['Academy', 'Guild']);
    assert.equal(optionsIn(field('relations').fields!.find((f) => f.key === 'stance')!, index).at(-1)!.value, 'Owes a debt');
    assert.deepEqual(['corporation', ' Law Enforcement', 'GUILD', ' New one '].map((t) => matchOption(kinds, t)), ['corporation', 'law', 'Guild', 'New one']);
    assert.deepEqual(['law', 'Guild', undefined].map((v) => optionLabel(field('kind'), v)), ['Law enforcement', 'Guild', '']);
  });
  await check('export is stable and skips unknown ids', () => {
    const text = exportBundle(['beat-one', 'nope'], buildIndex(story), { title: 'T' }, { depth: 1, now: '2100-01-01' });
    assert.ok(text.startsWith('# T: story planning export\n\nExported 2100-01-01. Contains 1 beat, plus'));
    assert.ok(text.includes('`char-ghost` (missing)'));
  });
}

let server: RunningServer | undefined;
const began = Date.now();
try {
  server = await startServer({ port: PORT, projectsDir, distDir, presence: { claudeHome: agentHomes.claude, codexHome: agentHomes.codex, pollMs: 200 } });
  await run();
  await checkPresence();
  await checkGuides();
  await checkRules();
  console.log(`\nSELFTEST PASSED: ${passed} checks in ${((Date.now() - began) / 1000).toFixed(1)} s`);
} catch (err) {
  console.error(err);
  console.error(`\nSELFTEST FAILED after ${passed} passed checks`);
  process.exitCode = 1;
} finally {
  await server?.close();
  for (const dir of [projectsDir, distDir]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
