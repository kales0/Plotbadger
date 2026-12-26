// Small synchronous file helpers: tolerant reads, atomic writes, a cross-process lock.
// Everything is synchronous on purpose: files are small, and it makes each change one uninterrupted step.

import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** An error with an HTTP status. The CLI prints only the message. */
export class BadgerError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function sleepSync(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const TRANSIENT = new Set(['EPERM', 'EBUSY', 'EACCES']);

/** On Windows an open handle in another process (editor, antivirus) makes file operations fail briefly. */
export function retryTransient<T>(fn: () => T): T {
  for (let attempt = 0; ; attempt++) {
    try { return fn(); }
    catch (err) {
      if (attempt >= 10 || !TRANSIENT.has((err as NodeJS.ErrnoException).code ?? '')) throw err;
      sleepSync(20 + attempt * 15);
    }
  }
}

/** Decodes UTF-8 (with or without BOM) and UTF-16 with BOM. Throws instead of silently mangling other encodings. */
export function decodeText(bytes: Uint8Array): string {
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  try { return new TextDecoder(encoding, { fatal: true }).decode(bytes); }
  catch { throw new Error('the file is not valid UTF-8 text; save it as UTF-8'); }
}

export function readTextFile(file: string): string {
  return decodeText(retryTransient(() => fs.readFileSync(file)));
}

/** Write to a temp file in `tmpDir` (same volume), flush, then rename over the target. */
export function writeFileAtomic(file: string, data: string | Uint8Array, tmpDir: string): void {
  fs.mkdirSync(tmpDir, { recursive: true });
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(tmpDir, `${path.basename(file)}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`);
  try {
    const fd = fs.openSync(tmp, 'w');
    try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); }
    finally { fs.closeSync(fd); }
    retryTransient(() => fs.renameSync(tmp, file));
  } catch (err) {
    fs.rmSync(tmp, { force: true });
    throw err;
  }
}

/** Appends one line, first closing off a line that a crash may have cut short. */
export function appendLine(file: string, line: string): void {
  retryTransient(() => {
    const fd = fs.openSync(file, 'a+');
    try {
      const { size } = fs.fstatSync(fd);
      const last = Buffer.alloc(1);
      if (size > 0) fs.readSync(fd, last, 0, 1, size - 1);
      fs.writeSync(fd, `${size > 0 && last[0] !== 0x0a ? '\n' : ''}${line}\n`);
    } finally { fs.closeSync(fd); }
  });
}

export function toJson(value: unknown): string {
  return `${JSON.stringify(value, null, 2)}\n`;
}

/** JSON with sorted keys, so equal content compares equal whatever the key order or formatting. */
export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((v) => stableStringify(v ?? null)).join(',')}]`;
  if (value && typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    return `{${Object.keys(rec).filter((k) => rec[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stableStringify(rec[k])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export function contentHash(value: unknown): string {
  return createHash('sha1').update(stableStringify(value)).digest('hex').slice(0, 16);
}

export function newEntryId(): string {
  return `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
}

/** Local time as YYYY-MM-DD_HHMMSS, for file and folder names. */
export function fileStamp(date: Date): string {
  const p = (n: number): string => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

export function listDir(dir: string): fs.Dirent[] {
  try { return fs.readdirSync(dir, { withFileTypes: true }); }
  catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

function lockIsStale(file: string): boolean {
  try {
    const pid = Number(fs.readFileSync(file, 'utf8'));
    if (pid === process.pid) return true; // left by a crashed process that had our id; we never nest locks
    if (pid) {
      try { process.kill(pid, 0); }
      catch (err) { if ((err as NodeJS.ErrnoException).code === 'ESRCH') return true; }
    }
    // The lock is held for milliseconds; a minute means a crash whose process id was reused.
    return Date.now() - fs.statSync(file).mtimeMs > 60_000;
  } catch { return false; }
}

/** Runs fn while holding a lock file, so the server and any number of CLI processes take turns. */
export function withFileLock<T>(file: string, fn: () => T): T {
  const deadline = Date.now() + 20_000;
  for (;;) {
    try {
      const fd = fs.openSync(file, 'wx');
      fs.writeSync(fd, String(process.pid));
      fs.closeSync(fd);
      break;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code ?? '';
      if (code !== 'EEXIST' && !TRANSIENT.has(code)) throw err;
      if (lockIsStale(file)) fs.rmSync(file, { force: true });
      else if (Date.now() > deadline) throw new BadgerError(503, `Another Plotbadger process is holding ${file}. If none is running, delete that file.`);
      else sleepSync(8 + Math.random() * 12);
    }
  }
  try { return fn(); }
  finally { retryTransient(() => fs.rmSync(file, { force: true })); }
}
