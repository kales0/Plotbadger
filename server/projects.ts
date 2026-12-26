// The projects folder: listing and creating projects.

import fs from 'node:fs';
import path from 'node:path';
import type { ProjectInfo } from '../shared/types.ts';
import { COLLECTION_KEYS, slugify } from '../shared/schema.ts';
import { readProjectFile } from './entityFile.ts';
import { BadgerError, listDir, toJson } from './fsutil.ts';

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]*$/;

export function projectInfo(projectsDir: string, slug: string): ProjectInfo {
  const dir = path.join(projectsDir, slug);
  const file = path.join(dir, 'project.json');
  let entityCount = 0;
  let newest = fs.statSync(file).mtimeMs;
  for (const key of COLLECTION_KEYS) {
    for (const d of listDir(path.join(dir, key))) {
      if (!d.isFile() || !d.name.endsWith('.json')) continue;
      entityCount++;
      newest = Math.max(newest, fs.statSync(path.join(dir, key, d.name), { throwIfNoEntry: false })?.mtimeMs ?? 0);
    }
  }
  const read = readProjectFile(file);
  const project = read.state === 'ok' ? read.value : { title: slug, tagline: undefined, icon: undefined };
  return { slug, title: project.title, ...(typeof project.icon === 'string' && project.icon ? { icon: project.icon } : {}), tagline: project.tagline, dir, entityCount, updatedAt: new Date(newest).toISOString() };
}

export function isProject(projectsDir: string, slug: string): boolean {
  return SLUG_PATTERN.test(slug) && fs.existsSync(path.join(projectsDir, slug, 'project.json'));
}

export function listProjects(projectsDir: string): ProjectInfo[] {
  return listDir(projectsDir)
    .filter((d) => d.isDirectory() && isProject(projectsDir, d.name))
    .map((d) => projectInfo(projectsDir, d.name))
    .sort((a, b) => a.title.localeCompare(b.title));
}

export function createProject(projectsDir: string, title: unknown, slug?: unknown): ProjectInfo {
  if (typeof title !== 'string' || !title.trim()) throw new BadgerError(400, 'A project needs a title');
  if (slug != null && slug !== '' && (typeof slug !== 'string' || !SLUG_PATTERN.test(slug) || slug.length > 60)) {
    throw new BadgerError(400, `Invalid slug ${JSON.stringify(slug)}: use lowercase letters, digits and dashes`);
  }
  let chosen = typeof slug === 'string' && slug ? slug : slugify(title);
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/.test(chosen)) chosen += '-project'; // names Windows reserves
  if (!slug) {
    const base = chosen;
    for (let n = 2; fs.existsSync(path.join(projectsDir, chosen)); n++) chosen = `${base}-${n}`;
  }
  const dir = path.join(projectsDir, chosen);
  fs.mkdirSync(projectsDir, { recursive: true });
  try { fs.mkdirSync(dir); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'EEXIST') throw new BadgerError(409, `The folder "${chosen}" already exists`);
    throw err;
  }
  fs.writeFileSync(path.join(dir, 'project.json'), toJson({ title: title.trim() }));
  return projectInfo(projectsDir, chosen);
}
