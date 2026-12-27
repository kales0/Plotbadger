// Dated copies of a project folder, kept in .badger/snapshots/. Excludes media/ and every folder whose name starts
// with a dot: .badger/ itself, and .git/ when the author keeps the project under version control.

import fs from 'node:fs';
import path from 'node:path';
import type { SnapshotInfo } from '../shared/types.ts';
import { slugify } from '../shared/schema.ts';
import { fileStamp, listDir, retryTransient } from './fsutil.ts';

const KEEP = 40;
const AUTO_INTERVAL_MS = 20 * 60 * 60 * 1000;
const NAME = /^(\d{4})-(\d\d)-(\d\d)_(\d\d)(\d\d)(\d\d)(?:_(.+))?$/;

const snapshotsDir = (projectDir: string): string => path.join(projectDir, '.badger', 'snapshots');

function countFiles(dir: string): number {
  return listDir(dir).reduce((n, d) => n + (d.isDirectory() ? countFiles(path.join(dir, d.name)) : 1), 0);
}

function copyTree(from: string, to: string, skip: (d: fs.Dirent) => boolean = () => false): number {
  fs.mkdirSync(to, { recursive: true });
  let files = 0;
  for (const d of listDir(from)) {
    if (skip(d)) continue;
    const [src, dest] = [path.join(from, d.name), path.join(to, d.name)];
    if (d.isDirectory()) files += copyTree(src, dest);
    else if (d.isFile()) { retryTransient(() => fs.copyFileSync(src, dest)); files++; }
  }
  return files;
}

/** Newest first. */
export function listSnapshots(projectDir: string): SnapshotInfo[] {
  return listDir(snapshotsDir(projectDir))
    .filter((d) => d.isDirectory() && NAME.test(d.name))
    .map((d) => {
      const [, y, mo, da, h, mi, s, label] = NAME.exec(d.name)!;
      const at = new Date(+y, +mo - 1, +da, +h, +mi, +s).toISOString();
      return { name: d.name, at, ...(label ? { label } : {}), files: countFiles(path.join(snapshotsDir(projectDir), d.name)) };
    })
    .sort((a, b) => b.name.localeCompare(a.name));
}

export function createSnapshot(projectDir: string, label?: string): SnapshotInfo {
  const dir = snapshotsDir(projectDir);
  const taken = new Set(listDir(dir).map((d) => d.name.slice(0, 17)));
  let when = new Date();
  while (taken.has(fileStamp(when))) when = new Date(when.getTime() + 1000);

  const cleanLabel = label?.trim() ? slugify(label) : undefined;
  const name = fileStamp(when) + (cleanLabel ? `_${cleanLabel}` : '');
  // Copied under a temporary name first, so an interrupted copy is never mistaken for a snapshot.
  const partial = path.join(dir, `.partial-${process.pid}-${name}`);
  const files = copyTree(projectDir, partial, (d) => d.isDirectory() && (d.name === 'media' || d.name.startsWith('.')));
  retryTransient(() => fs.renameSync(partial, path.join(dir, name)));

  for (const old of listSnapshots(projectDir).slice(KEEP)) fs.rmSync(path.join(dir, old.name), { recursive: true, force: true });
  when.setMilliseconds(0);
  return { name, at: when.toISOString(), ...(cleanLabel ? { label: cleanLabel } : {}), files };
}

export function autoSnapshotDue(projectDir: string): boolean {
  const newest = listDir(snapshotsDir(projectDir)).filter((d) => NAME.test(d.name)).map((d) => d.name).sort().at(-1);
  if (!newest) return true;
  const [, y, mo, da, h, mi, s] = NAME.exec(newest)!;
  return Date.now() - new Date(+y, +mo - 1, +da, +h, +mi, +s).getTime() > AUTO_INTERVAL_MS;
}
