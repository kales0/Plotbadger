// Small helpers over node:http: bodies, JSON replies, file replies.

import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { CONTENT_TYPES, extensionOf } from './media.ts';
import { BadgerError } from './fsutil.ts';

const MAX_JSON_BYTES = 25 * 1024 * 1024;

export function sendJson(res: ServerResponse, status: number, value: unknown): void {
  const body = JSON.stringify(value);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

export function sendHtml(res: ServerResponse, status: number, html: string): void {
  res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
  res.end(html);
}

export function readBody(req: IncomingMessage, maxBytes: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const tooLarge = (): void => reject(new BadgerError(413, `The upload is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`));
    if (Number(req.headers['content-length'] ?? 0) > maxBytes) { tooLarge(); return; }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBytes) { chunks.length = 0; tooLarge(); } else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('aborted', () => reject(new BadgerError(400, 'The request was aborted')));
  });
}

export async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const text = (await readBody(req, MAX_JSON_BYTES)).toString('utf8');
  let value: unknown;
  try { value = text ? JSON.parse(text) : {}; }
  catch { throw new BadgerError(400, 'The request body is not valid JSON'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadgerError(400, 'The request body must be a JSON object');
  return value as Record<string, unknown>;
}

/** Sends a file with ETag and single-range support (video seeking needs ranges). */
export function sendFile(req: IncomingMessage, res: ServerResponse, file: string, cacheControl: string): void {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw new BadgerError(404, 'File not found');
  const etag = `"${stat.size.toString(16)}-${Math.round(stat.mtimeMs).toString(16)}"`;
  const headers: Record<string, string | number> = {
    'content-type': CONTENT_TYPES[extensionOf(file)] ?? 'application/octet-stream',
    'cache-control': cacheControl, etag, 'accept-ranges': 'bytes', 'x-content-type-options': 'nosniff',
  };
  // An SVG opened directly is a document that could run scripts with access to the API.
  if (extensionOf(file) === 'svg') headers['content-security-policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

  if (req.headers['if-none-match'] === etag) { res.writeHead(304, headers).end(); return; }
  let [start, end, status] = [0, stat.size - 1, 200];
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  if (range && (range[1] || range[2])) {
    if (range[1]) { start = Number(range[1]); if (range[2]) end = Math.min(end, Number(range[2])); }
    else start = Math.max(0, stat.size - Number(range[2]));
    if (start > end) { res.writeHead(416, { 'content-range': `bytes */${stat.size}` }).end(); return; }
    status = 206;
    headers['content-range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  headers['content-length'] = stat.size === 0 ? 0 : end - start + 1;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || stat.size === 0) { res.end(); return; }
  fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
}
