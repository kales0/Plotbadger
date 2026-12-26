// Typed wrappers over the HTTP API (docs/SPEC.md §4). Views use lib/store.ts, not this file.

import type { MergeAnswer } from '../../shared/merge.ts';
import type {
  ActivityEntry, CollectionKey, Entity, HistoryEntry, BadgerState, Project, ProjectInfo, SnapshotInfo,
} from '../../shared/types.ts';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown, extra?: Record<string, string>): Promise<T> {
  const isBlob = body instanceof Blob;
  const headers: Record<string, string> = { 'x-badger-actor': 'user', ...extra };
  if (body !== undefined && !isBlob) headers['content-type'] = 'application/json';
  const payload = body === undefined ? undefined : isBlob ? body : JSON.stringify(body);
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers,
      body: payload,
      // Lets a save that is flushed while the page closes still reach the server (browsers cap this at 64 KB).
      keepalive: typeof payload === 'string' && method !== 'GET' && payload.length < 20_000,
    });
  } catch {
    throw new ApiError('The Plotbadger server is not reachable.', 0);
  }
  const text = await res.text();
  let data: unknown;
  try { data = text ? JSON.parse(text) : undefined; } catch { data = undefined; }
  if (!res.ok) {
    const message = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : `${res.status} ${res.statusText}`;
    throw new ApiError(message, res.status);
  }
  if (data === undefined) throw new ApiError('The server sent an unreadable answer.', res.status);
  return data as T;
}

const p = (slug: string) => `/api/p/${encodeURIComponent(slug)}`;

export const api = {
  projects: () => request<ProjectInfo[]>('GET', '/api/projects'),
  createProject: (title: string) => request<ProjectInfo>('POST', '/api/projects', { title }),
  state: (slug: string) => request<BadgerState>('GET', `${p(slug)}/state`),
  eventsUrl: (slug: string) => `${p(slug)}/events`,

  createEntity: (slug: string, body: { type: CollectionKey; name: string } & Record<string, unknown>) =>
    request<Entity>('POST', `${p(slug)}/entities`, body),
  patchEntity: (slug: string, id: string, patch: Record<string, unknown>) =>
    request<Entity>('PATCH', `${p(slug)}/entities/${encodeURIComponent(id)}`, patch),
  deleteEntity: (slug: string, id: string) =>
    request<{ ok: true }>('DELETE', `${p(slug)}/entities/${encodeURIComponent(id)}`),
  merge: (slug: string, stays: string, goes: string[], ask: boolean) =>
    request<MergeAnswer>('POST', `${p(slug)}/merge`, { stays, goes, request: ask }),
  undoMerge: (slug: string, undo: string) => request<MergeAnswer>('POST', `${p(slug)}/merge/undo`, { undo }),
  patchProject: (slug: string, patch: Record<string, unknown>) =>
    request<Project>('PATCH', `${p(slug)}/project`, patch),

  uploadMedia: (slug: string, file: Blob, filename: string) =>
    // Header values must be Latin-1; the server decodes the name.
    request<{ src: string }>('POST', `${p(slug)}/media`, file, {
      'x-filename': encodeURIComponent(filename),
      'content-type': file.type || 'application/octet-stream',
    }),

  activity: (slug: string, limit: number) => request<ActivityEntry[]>('GET', `${p(slug)}/activity?limit=${limit}`),
  history: (slug: string, id: string, limit = 50) =>
    request<HistoryEntry[]>('GET', `${p(slug)}/history?id=${encodeURIComponent(id)}&limit=${limit}`),
  restoreHistory: (slug: string, id: string, entryId: string) =>
    request<Entity>('POST', `${p(slug)}/history/restore`, { id, entryId }),
  acceptReview: (slug: string, ids: string[] | 'all') => request<{ ok: true }>('POST', `${p(slug)}/review/accept`, { ids }),
  revertReview: (slug: string, id: string) => request<{ ok: true }>('POST', `${p(slug)}/review/revert`, { id }),
  snapshots: (slug: string) => request<SnapshotInfo[]>('GET', `${p(slug)}/snapshots`),
  createSnapshot: (slug: string, label?: string) => request<SnapshotInfo>('POST', `${p(slug)}/snapshots`, { label }),
  saveExport: (slug: string, filename: string, content: string) =>
    request<{ path: string }>('POST', `${p(slug)}/exports`, { filename, content }),
};
