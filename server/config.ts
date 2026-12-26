// Where the app, the data and the port are. Order: flags, then environment, then badger.config.json, then defaults.

import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTextFile } from './fsutil.ts';

/** The app folder (the one that contains server/, cli/, src/). */
export const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export interface BadgerConfig {
  projectsDir: string;       // absolute
  port: number;
  defaultProject?: string;
  distDir: string;           // absolute
}

export interface ConfigFlags { projectsDir?: string; port?: string | number }

function parsePort(value: string | number, source: string): number {
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error(`Invalid port "${value}" (from ${source})`);
  return port;
}

export function loadConfig(flags: ConfigFlags = {}): BadgerConfig {
  const file = path.join(APP_ROOT, 'badger.config.json');
  let fromFile: { projectsDir?: string; port?: number; defaultProject?: string } = {};
  if (existsSync(file)) {
    try { fromFile = JSON.parse(readTextFile(file)); }
    catch (err) { throw new Error(`badger.config.json is not valid JSON: ${(err as Error).message}`); }
  }
  // A path typed on the command line is relative to where it was typed; one in the config, to the app.
  const projectsDir = flags.projectsDir ? path.resolve(flags.projectsDir)
    : path.resolve(APP_ROOT, process.env.BADGER_PROJECTS_DIR || fromFile.projectsDir || 'projects');
  const port = flags.port !== undefined ? parsePort(flags.port, '--port')
    : process.env.BADGER_PORT ? parsePort(process.env.BADGER_PORT, 'BADGER_PORT')
      : parsePort(fromFile.port ?? 4747, 'badger.config.json');
  return { projectsDir, port, defaultProject: fromFile.defaultProject || undefined, distDir: path.join(APP_ROOT, 'dist') };
}
