// The Plotbadger server: JSON API, live events, media and the built UI. Listens on 127.0.0.1 only.
// Run directly, or through startServer() (used by `badger start` and the self-test).

import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import type { BadgerState, ServerEvent } from '../shared/types.ts';
import type { MergeAnswer } from '../shared/merge.ts';
import { cleanTask } from '../shared/validate.ts';
import { loadConfig } from './config.ts';
import { BadgerError } from './fsutil.ts';
import { readBody, readJsonBody, sendFile, sendHtml, sendJson } from './http.ts';
import { MAX_MEDIA_BYTES, isMediaFile, isSafeSegment, saveExport, saveMedia } from './media.ts';
import { PresenceTracker, presenceSettings } from './presence.ts';
import type { PresenceSettings } from './presence.ts';
import { ProjectStore } from './projectStore.ts';
import { SLUG_PATTERN, createProject, isProject, listProjects } from './projects.ts';

const PING_MS = 25_000;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface ServerOptions {
  projectsDir: string;
  port: number;
  distDir: string;
  /** Shown instead of the UI when there is no build to serve. */
  buildError?: string;
  /** Where the logs of agents are and how patiently they are watched (server/presence.ts). The self-test sets it. */
  presence?: Partial<PresenceSettings>;
}

export interface RunningServer { url: string; port: number; close(): Promise<void> }

export async function startServer(opts: ServerOptions): Promise<RunningServer> {
  fs.mkdirSync(opts.projectsDir, { recursive: true });
  const stores = new Map<string, ProjectStore>();
  const presence = new Map<ProjectStore, PresenceTracker>(); // who is at work on each open project
  const agentSettings = presenceSettings(opts.presence);
  const clients = new Set<ServerResponse>();

  const send = (client: ServerResponse, event: ServerEvent): void => { client.write(`data: ${JSON.stringify(event)}\n\n`); };

  function storeFor(slug: string): ProjectStore {
    if (!SLUG_PATTERN.test(slug)) throw new BadgerError(400, 'Invalid project name');
    const open = stores.get(slug);
    if (open) {
      if (fs.existsSync(open.dir)) return open;
      closeStore(open);
      stores.delete(slug);
    }
    if (!isProject(opts.projectsDir, slug)) throw new BadgerError(404, `There is no project "${slug}"`);
    const store = new ProjectStore(path.join(opts.projectsDir, slug), { watch: true });
    stores.set(slug, store);
    presence.set(store, new PresenceTracker(store, agentSettings));
    return store;
  }

  function closeStore(store: ProjectStore): void {
    presence.get(store)?.close();
    presence.delete(store);
    store.close();
  }

  function openEventStream(req: IncomingMessage, res: ServerResponse, store: ProjectStore): void {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    send(res, { type: 'hello' });
    const unsubscribe = store.subscribe((event) => send(res, event));
    const ping = setInterval(() => res.write(': ping\n\n'), PING_MS);
    clients.add(res);
    res.on('error', () => res.destroy());
    res.on('close', () => { clearInterval(ping); unsubscribe(); clients.delete(res); });
  }

  async function handleProjectApi(req: IncomingMessage, res: ServerResponse, slug: string, rest: string[], query: URLSearchParams): Promise<void> {
    const store = storeFor(slug);
    const actor = actorOf(req);
    const task = taskOf(req);
    const [resource, arg, ...extra] = rest;
    const route = `${req.method} ${resource ?? ''}${arg === undefined ? '' : '/*'}`;
    if (extra.length) throw new BadgerError(404, 'Unknown API address');
    const limit = (fallback: number): number => {
      const n = Number(query.get('limit') ?? fallback);
      return Number.isInteger(n) && n > 0 ? Math.min(n, 5000) : fallback;
    };

    switch (route) {
      case 'GET state': return sendJson(res, 200, { ...store.state(), presence: presence.get(store)?.list() ?? [] } satisfies BadgerState);
      case 'GET events': return openEventStream(req, res, store);

      case 'POST entities': {
        const { type, ...fields } = await readJsonBody(req);
        return sendJson(res, 201, store.create(String(type), fields, actor, task));
      }
      case 'PATCH entities/*': return sendJson(res, 200, store.update(arg, await readJsonBody(req), actor, task));
      case 'DELETE entities/*': store.remove(arg, actor, task); return sendJson(res, 200, { ok: true });
      case 'POST merge': {
        const { stays, goes, request } = await readJsonBody(req);
        const ids = [goes].flat();
        if (typeof stays !== 'string' || !ids.length || !ids.every((x) => typeof x === 'string')) throw new BadgerError(400, '"stays" must be an id and "goes" an id or a list of ids');
        const { entities, gone, project, undo } = store.merge(stays, ids as string[], actor, task, { request: request !== false });
        return sendJson(res, 200, { entities, gone, project, undo } satisfies MergeAnswer);
      }
      case 'POST merge/*': {
        if (arg !== 'undo') break;
        const { undo } = await readJsonBody(req);
        if (typeof undo !== 'string') throw new BadgerError(400, '"undo" is required');
        return sendJson(res, 200, store.undoMerge(undo, actor, task));
      }
      case 'PATCH project': return sendJson(res, 200, store.updateProject(await readJsonBody(req), actor, task));

      case 'POST media': {
        const filename = decode(String(req.headers['x-filename'] ?? ''));
        return sendJson(res, 201, { src: saveMedia(store.dir, filename, await readBody(req, MAX_MEDIA_BYTES)) });
      }
      case 'POST exports': {
        const { filename, content } = await readJsonBody(req);
        if (typeof filename !== 'string' || typeof content !== 'string') throw new BadgerError(400, '"filename" and "content" must be text');
        return sendJson(res, 201, { path: saveExport(store.dir, filename, content) });
      }

      case 'GET activity': return sendJson(res, 200, store.activity(limit(200)));
      case 'GET history': return sendJson(res, 200, store.history(query.get('id') ?? '', limit(50)));
      case 'POST history/*': {
        if (arg !== 'restore') break;
        const { id, entryId } = await readJsonBody(req);
        if (typeof id !== 'string' || typeof entryId !== 'string') throw new BadgerError(400, '"id" and "entryId" are required');
        return sendJson(res, 200, store.restoreHistory(id, entryId, actor, task) ?? { ok: true, deleted: id });
      }

      case 'POST review/*': {
        const { ids, id } = await readJsonBody(req);
        if (arg === 'accept') {
          if (ids !== 'all' && !(Array.isArray(ids) && ids.every((x) => typeof x === 'string'))) throw new BadgerError(400, '"ids" must be a list of ids, or "all"');
          store.acceptReview(ids as string[] | 'all');
        } else if (arg === 'revert') {
          if (typeof id !== 'string') throw new BadgerError(400, '"id" is required');
          store.revertReview(id, actor, task);
        } else break;
        return sendJson(res, 200, { ok: true });
      }

      case 'GET snapshots': return sendJson(res, 200, store.snapshots());
      case 'POST snapshots': {
        const { label } = await readJsonBody(req);
        return sendJson(res, 201, store.snapshot(typeof label === 'string' ? label : undefined));
      }
    }
    throw new BadgerError(404, 'Unknown API address');
  }

  function serveMedia(req: IncomingMessage, res: ServerResponse, segments: string[]): void {
    const [slug, ...file] = segments;
    if (!SLUG_PATTERN.test(slug ?? '') || !file.length || !file.every(isSafeSegment)) throw new BadgerError(400, 'Invalid media address');
    if (!isMediaFile(file.at(-1)!)) throw new BadgerError(404, 'File not found');
    // Uploaded files carry a content hash in their name and never change; files dropped in by hand may.
    const cache = /-[0-9a-f]{8}\.\w+$/.test(file.at(-1)!) ? 'private, max-age=31536000, immutable' : 'no-cache';
    sendFile(req, res, path.join(opts.projectsDir, slug, 'media', ...file), cache);
  }

  function serveApp(req: IncomingMessage, res: ServerResponse, segments: string[]): void {
    const indexFile = path.join(opts.distDir, 'index.html');
    const file = path.join(opts.distDir, ...segments);
    const wanted = segments.length > 0 && segments.every(isSafeSegment) && fs.statSync(file, { throwIfNoEntry: false })?.isFile();
    if (wanted && file !== indexFile) return sendFile(req, res, file, segments[0] === 'assets' ? 'public, max-age=31536000, immutable' : 'no-cache');
    // A missing file must fail as such. Answering with index.html hides the error, and a browser that asked for
    // an icon or an image keeps the page it got in its place for a long time.
    if (segments[0] === 'assets' || /\.[a-z0-9]{1,10}$/i.test(segments.at(-1) ?? '')) throw new BadgerError(404, 'File not found');
    if (fs.existsSync(indexFile)) return sendFile(req, res, indexFile, 'no-cache');
    sendHtml(res, 503, noBuildPage(opts.buildError));
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    refuseForeignSites(req);
    const [rawPath, rawQuery = ''] = (req.url ?? '/').split('?', 2);
    const segments = rawPath.split('/').filter(Boolean).map(decode);
    const isRead = req.method === 'GET' || req.method === 'HEAD';

    if (segments[0] === 'api') {
      if (segments[1] === 'projects' && segments.length === 2) {
        if (req.method === 'GET') return sendJson(res, 200, listProjects(opts.projectsDir));
        if (req.method === 'POST') {
          const { title, slug } = await readJsonBody(req);
          return sendJson(res, 201, createProject(opts.projectsDir, title, slug));
        }
      }
      if (segments[1] === 'p' && segments[2]) return handleProjectApi(req, res, segments[2], segments.slice(3), new URLSearchParams(rawQuery));
      throw new BadgerError(404, 'Unknown API address');
    }
    if (!isRead) throw new BadgerError(405, 'Method not allowed');
    if (segments[0] === 'media') return serveMedia(req, res, segments.slice(1));
    serveApp(req, res, segments);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((err: Error) => {
      const status = err instanceof BadgerError ? err.status : 500;
      if (status === 500) console.error(`[plotbadger] ${req.method} ${req.url}:`, err);
      if (res.headersSent) { res.destroy(); return; }
      if (!req.complete) { res.setHeader('connection', 'close'); req.resume(); }
      sendJson(res, status, { error: err.message || 'Unexpected error' });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port, '127.0.0.1', () => { server.off('error', reject); resolve(); });
  });

  // Polling, because the build deletes and recreates dist/. The pause lets the build finish writing.
  const indexFile = path.join(opts.distDir, 'index.html');
  let reloadTimer: NodeJS.Timeout | undefined;
  const onBuild = (now: fs.Stats, before: fs.Stats): void => {
    if (now.mtimeMs === 0 || now.mtimeMs === before.mtimeMs) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => { for (const client of clients) send(client, { type: 'reload' }); }, 400);
  };
  fs.watchFile(indexFile, { interval: 1000, persistent: false }, onBuild);

  return {
    url: `http://localhost:${opts.port}`,
    port: opts.port,
    close: () => new Promise((resolve) => {
      fs.unwatchFile(indexFile, onBuild);
      clearTimeout(reloadTimer);
      for (const store of stores.values()) closeStore(store);
      for (const client of clients) client.end();
      server.close(() => resolve());
      server.closeAllConnections();
    }),
  };
}

function decode(value: string): string {
  try { return decodeURIComponent(value); }
  catch { throw new BadgerError(400, 'Invalid encoding in the address'); }
}

function actorOf(req: IncomingMessage): string {
  const actor = String(req.headers['x-badger-actor'] ?? '').replace(/[^\w:. -]/g, '').trim().slice(0, 80);
  return actor || 'user';
}

function taskOf(req: IncomingMessage): string | undefined {
  const raw = String(req.headers['x-badger-task'] ?? '');
  // Node reads header bytes as Latin-1; most clients send UTF-8.
  const text = Buffer.from(raw, 'latin1').toString('utf8');
  return cleanTask(text.includes('\ufffd') ? raw : text);
}

/** Any website open in the browser can send requests to localhost. Only pages served from this machine may. */
function refuseForeignSites(req: IncomingMessage): void {
  const hostname = (url: string): string => { try { return new URL(url).hostname; } catch { return ''; } };
  const { host, origin } = req.headers;
  if (!LOCAL_HOSTS.has(hostname(`http://${host}`)) || (origin !== undefined && !LOCAL_HOSTS.has(hostname(origin)))) {
    throw new BadgerError(403, 'Plotbadger only answers requests from this computer');
  }
}

function noBuildPage(buildError?: string): string {
  const detail = (buildError ?? 'The UI has not been built yet.').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]!);
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>Plotbadger</title>
<body style="font: 1rem/1.6 system-ui, sans-serif; max-width: 40rem; margin: 4rem auto; padding: 0 1rem">
<h1 style="font-size: 1.4rem">The Plotbadger server is running, but its interface could not be built</h1>
<p>Your planning data is safe and the API is available. To see the build error, run <code>badger build</code> in the Plotbadger folder, fix it, then reload this page.</p>
<pre style="white-space: pre-wrap">${detail}</pre></body></html>`;
}

const runDirectly = process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (runDirectly) {
  const { values } = parseArgs({ options: { port: { type: 'string' }, 'projects-dir': { type: 'string' } } });
  const config = loadConfig({ port: values.port, projectsDir: values['projects-dir'] });
  startServer(config).then(
    (running) => console.log(`Plotbadger server on ${running.url} (projects: ${config.projectsDir})`),
    (err: Error) => { console.error(`Could not start the server: ${err.message}`); process.exitCode = 1; },
  );
}
