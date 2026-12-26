// Uploaded images and other media, and exported text files. File names never come straight from the client.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { slugify } from '../shared/schema.ts';
import { BadgerError, listDir, writeFileAtomic } from './fsutil.ts';

export const MAX_MEDIA_BYTES = 50 * 1024 * 1024;

export const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8', map: 'application/json; charset=utf-8', txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon', woff2: 'font/woff2', woff: 'font/woff',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', pdf: 'application/pdf',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac',
};

const MEDIA_EXTENSIONS = new Set([
  'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'mp4', 'webm', 'mov', 'pdf', 'mp3', 'wav', 'ogg', 'm4a', 'flac',
]);

export const extensionOf = (name: string): string => path.extname(name).slice(1).toLowerCase();
export const isMediaFile = (name: string): boolean => MEDIA_EXTENSIONS.has(extensionOf(name));

/** One path segment that cannot leave its folder: no separators, drive letters, streams or dotfiles. */
export function isSafeSegment(segment: string): boolean {
  return segment.length > 0 && segment.length < 200 && !segment.startsWith('.') && !/[\\/:*?"<>|\x00-\x1f]/.test(segment);
}

/** Saves the bytes and returns "media/<file>". The same content is stored once. */
export function saveMedia(projectDir: string, filename: string, bytes: Uint8Array): string {
  const base = filename.split(/[\\/]/).pop() ?? '';
  const ext = extensionOf(base);
  if (!MEDIA_EXTENSIONS.has(ext)) throw new BadgerError(415, `Files of type ".${ext}" are not accepted. Use an image, video, audio or PDF file.`);
  if (bytes.length === 0) throw new BadgerError(400, 'The uploaded file is empty');

  const dir = path.join(projectDir, 'media');
  const hash = createHash('sha256').update(bytes).digest('hex');
  const suffix = `-${hash.slice(0, 8)}.${ext}`;
  const existing = listDir(dir).find((d) => d.isFile() && d.name.endsWith(suffix));
  if (existing) {
    if (fs.readFileSync(path.join(dir, existing.name)).equals(bytes)) return `media/${existing.name}`;
    throw new BadgerError(409, 'A different file with the same fingerprint exists'); // 1 in 4 billion; never overwrite
  }
  const name = slugify(base.slice(0, base.length - ext.length - 1)) + suffix;
  writeFileAtomic(path.join(dir, name), bytes, path.join(projectDir, '.badger', 'tmp'));
  return `media/${name}`;
}

const EXPORT_EXTENSIONS = new Set(['md', 'json', 'txt', 'csv', 'html']);

/** Writes <projectDir>/exports/<name> and returns the absolute path. */
export function saveExport(projectDir: string, filename: string, content: string): string {
  let name = (filename.split(/[\\/]/).pop() ?? '').replace(/[:*?"<>|\x00-\x1f]/g, '-').replace(/^[.\s]+|[.\s]+$/g, '');
  if (!name) throw new BadgerError(400, '"filename" is not usable as a file name');
  if (!EXPORT_EXTENSIONS.has(extensionOf(name))) name += '.md';
  // Windows treats these names as devices, whatever the extension.
  if (/^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name)) name = `_${name}`;
  if (name.length > 150) name = `${name.slice(0, 140)}.${extensionOf(name)}`;
  const file = path.join(projectDir, 'exports', name);
  writeFileAtomic(file, content, path.join(projectDir, '.badger', 'tmp'));
  return file;
}
