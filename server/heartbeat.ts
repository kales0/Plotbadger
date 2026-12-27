// The heartbeat a `badger` command leaves in the project it worked on: `.badger/presence/<agent>.json`.
// One small file per agent session, replaced by each command. It is bookkeeping like reads.json: no entry,
// nothing to review, and `.badger/` is left out of snapshots and exports. A running server sees the file
// change and works out who is at work (server/presence.ts).

import fs from 'node:fs';
import path from 'node:path';
import type { AgentKind } from '../shared/types.ts';
import { parseHeartbeat } from '../shared/presence.ts';
import type { Heartbeat } from '../shared/presence.ts';
import { listDir, retryTransient } from './fsutil.ts';

export const presenceDir = (projectDir: string): string => path.join(projectDir, '.badger', 'presence');

/** What the command line knows about a command; the rest of a heartbeat comes from the environment. */
export type Beat = Pick<Heartbeat, 'actor' | 'task' | 'cmd' | 'ok' | 'id' | 'name' | 'other' | 'count' | 'dry'>;

type Env = Record<string, string | undefined>;
const SAFE_ID = /^[\w.-]{1,120}$/;
/** A command without --task keeps the task its agent last named, for this long. Reading rarely names one. */
const TASK_KEPT_MS = 10 * 60_000;

/**
 * Which agent is running this command, from what its shell sets:
 * Claude Code sets CLAUDECODE, AI_AGENT, CLAUDE_CODE_SESSION_ID (a subagent has its parent's) and CLAUDE_PID;
 * Codex sets CODEX_SESSION_ID (shared by a session and its subagents) and CODEX_THREAD_ID (the thread itself).
 */
export function agentFromEnv(env: Env = process.env): Pick<Heartbeat, 'kind' | 'session' | 'thread' | 'pid'> {
  const id = (v: string | undefined): string | undefined => (v && SAFE_ID.test(v) ? v : undefined);
  if (env.CLAUDECODE || env.CLAUDE_CODE_SESSION_ID || env.AI_AGENT?.startsWith('claude-code')) {
    const pid = Number(env.CLAUDE_PID);
    return { kind: 'claude', session: id(env.CLAUDE_CODE_SESSION_ID), pid: Number.isInteger(pid) && pid > 0 ? pid : undefined };
  }
  if (env.CODEX_THREAD_ID || env.CODEX_SESSION_ID || env.CODEX_SANDBOX || env.CODEX_VERSION) {
    const [session, thread] = [id(env.CODEX_SESSION_ID), id(env.CODEX_THREAD_ID)];
    return { kind: 'codex', session: session ?? thread, thread: thread && thread !== session ? thread : undefined };
  }
  return { kind: 'other' };
}

/** One file per session; an agent without a session id has one per --as name. */
function fileName(kind: AgentKind, session: string | undefined, actor: string): string {
  const safe = (text: string): string => text.replace(/[^\w.-]+/g, '_').slice(0, 100);
  return `${session ? `${kind}-${safe(session)}` : `by-${safe(actor) || 'agent'}`}.json`;
}

/**
 * Records that an agent just ran a command on this project. Never throws: no command should fail, or be
 * held up, for its heartbeat. Written to a temporary file and renamed, so a reader never sees half of one.
 */
export function leaveHeartbeat(projectDir: string, beat: Beat, env: Env = process.env): void {
  try {
    const agent = agentFromEnv(env);
    const dir = presenceDir(projectDir);
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, fileName(agent.kind, agent.session, beat.actor));
    const heartbeat: Heartbeat = { v: 1, at: new Date().toISOString(), ...agent, ...beat, task: beat.task ?? taskBefore(file, beat.actor) };
    const tmp = `${file}.${process.pid}.tmp`;
    try {
      fs.writeFileSync(tmp, JSON.stringify(heartbeat));
      retryTransient(() => fs.renameSync(tmp, file));
    } catch (err) {
      fs.rmSync(tmp, { force: true });
      throw err;
    }
  } catch { /* the command itself went through; the sign in the app is only a convenience */ }
}

function taskBefore(file: string, actor: string): string | undefined {
  try {
    const last = parseHeartbeat(JSON.parse(fs.readFileSync(file, 'utf8')));
    return last && last.actor === actor && Date.now() - Date.parse(last.at) < TASK_KEPT_MS ? last.task : undefined;
  } catch { return undefined; }
}

export interface FoundHeartbeat { file: string; heartbeat: Heartbeat }

/**
 * The heartbeats newer than `maxAgeMs`. Files older than `pruneMs` are deleted on the way, as are
 * temporary files a crashed command left behind. `seen` holds what was read the time before: a file that
 * cannot be read at this moment, because a command is replacing it, counts as it was.
 */
export function readHeartbeats(projectDir: string, maxAgeMs: number, pruneMs: number, seen: Map<string, Heartbeat>, now = Date.now()): FoundHeartbeat[] {
  const dir = presenceDir(projectDir);
  const found: FoundHeartbeat[] = [];
  const before = new Map(seen);
  seen.clear();
  for (const entry of listDir(dir)) {
    if (!entry.isFile()) continue;
    const file = path.join(dir, entry.name);
    let heartbeat = before.get(entry.name);
    try {
      const age = now - fs.statSync(file).mtimeMs;
      if (age > pruneMs || (!entry.name.endsWith('.json') && age > 60_000)) { fs.rmSync(file, { force: true }); continue; }
      if (!entry.name.endsWith('.json')) continue;
      heartbeat = parseHeartbeat(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch { /* being replaced right now */ }
    if (!heartbeat) continue;
    seen.set(entry.name, heartbeat);
    if (now - Date.parse(heartbeat.at) <= maxAgeMs) found.push({ file: entry.name, heartbeat });
  }
  return found;
}
