// Commands that run or build the tool itself: start, dev, build, typecheck.

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { APP_ROOT, loadConfig } from '../server/config.ts';
import type { ConfigFlags, BadgerConfig } from '../server/config.ts';
import { startServer } from '../server/index.ts';

const VITE = path.join('node_modules', 'vite', 'bin', 'vite.js');
const TSC = path.join('node_modules', 'typescript', 'bin', 'tsc');

function runNode(args: string[]): number {
  const result = spawnSync(process.execPath, args, { cwd: APP_ROOT, stdio: 'inherit' });
  if (result.error) console.error(result.error.message);
  return result.status ?? 1;
}

export const build = (): number => runNode([VITE, 'build']);
export const typecheck = (): number => runNode([TSC, '--noEmit', '-p', '.']);

function newestMtime(target: string): number {
  const stat = fs.statSync(target, { throwIfNoEntry: false });
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.mtimeMs;
  return Math.max(0, ...fs.readdirSync(target).map((name) => newestMtime(path.join(target, name))));
}

function buildIsStale(config: BadgerConfig): boolean {
  const built = newestMtime(path.join(config.distDir, 'index.html'));
  return built === 0 || ['src', 'shared', 'index.html'].some((x) => newestMtime(path.join(APP_ROOT, x)) > built);
}

function openBrowser(url: string): void {
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}

async function alreadyRunning(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/projects`, { signal: AbortSignal.timeout(2000) });
    return res.ok && Array.isArray(await res.json());
  } catch { return false; }
}

export async function start(flags: ConfigFlags, open: boolean): Promise<number> {
  const config = loadConfig(flags);
  const url = `http://localhost:${config.port}`;
  if (await alreadyRunning(config.port)) {
    console.log(`Plotbadger is already running at ${url}`);
    if (open) openBrowser(url);
    return 0;
  }
  let buildError: string | undefined;
  if (buildIsStale(config)) {
    console.log('Building the interface…');
    if (build() !== 0) {
      buildError = 'The last build failed. The details are in the window where Plotbadger was started.';
      console.error(fs.existsSync(path.join(config.distDir, 'index.html'))
        ? '\nThe build failed. Starting with the previous version of the interface.'
        : '\nThe build failed. Starting without an interface; the API still works.');
    }
  }
  let server;
  try { server = await startServer({ ...config, buildError }); }
  catch (err) {
    const inUse = (err as NodeJS.ErrnoException).code === 'EADDRINUSE';
    console.error(inUse ? `Port ${config.port} is in use by another program. Try: badger start --port ${config.port + 1}` : (err as Error).message);
    return 1;
  }
  console.log(`\n  Plotbadger is running\n\n    Open      ${url}\n    Projects  ${config.projectsDir}\n\n  Leave this window open. Press Ctrl+C to stop.\n`);
  if (open) openBrowser(url);
  await new Promise<void>((resolve) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => resolve());
  });
  await server.close();
  return 0;
}

export function dev(flags: ConfigFlags): Promise<number> {
  const config = loadConfig({ projectsDir: flags.projectsDir });
  const children = [
    // The Vite proxy in vite.config.ts expects the server on 4747.
    spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join('server', 'index.ts'), '--port', '4747', '--projects-dir', config.projectsDir], { cwd: APP_ROOT, stdio: 'inherit' }),
    spawn(process.execPath, [VITE], { cwd: APP_ROOT, stdio: 'inherit' }),
  ];
  const stopAll = (): void => { for (const child of children) if (child.exitCode === null) child.kill(); };
  process.on('exit', stopAll);
  return new Promise((resolve) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => { stopAll(); resolve(0); });
    // Neither half is useful alone.
    for (const child of children) child.once('exit', (code) => { stopAll(); resolve(code ?? 0); });
  });
}
