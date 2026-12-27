// Which agents are at work on a project right now, for the sign in the sidebar.
//
// Two signals, combined here:
//   - Heartbeats. Every `badger` command that works on a project leaves one in `.badger/presence/`
//     (server/heartbeat.ts): who ran it, what it did, and the agent's session id from its environment.
//   - The agent's own session log. Between commands an agent is thinking or writing, and its log keeps
//     growing. Claude Code keeps `<home>/.claude/projects/<folder>/<session>.jsonl`, with each subagent in
//     `<session>/subagents/agent-<id>.jsonl` and an `agent-<id>.meta.json` beside it. Codex keeps
//     `<home>/.codex/sessions/<yyyy>/<mm>/<dd>/rollout-<time>-<thread>.jsonl`; its first line names the
//     thread, the session it belongs to, its working folder and, for a subagent, the thread that started it.
//
// These logs are the user's private files. They are looked at for five things only: which session a log
// belongs to, when it was last written, whether its turn has ended, how many subagents it has, and the
// short description each subagent was started with. That takes the modification time, the first line of
// a Codex log, the last line of a Codex log and the small meta file of a Claude subagent. A whole log is
// never read, nothing from a log is written anywhere or printed, and all of it is forgotten once no
// agent is at work. Nothing is looked at while no heartbeat is recent.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentKind, AgentPresence } from '../shared/types.ts';
import { agentName, describeHeartbeat } from '../shared/presence.ts';
import type { Heartbeat } from '../shared/presence.ts';
import { isRecord } from '../shared/validate.ts';
import { APP_ROOT } from './config.ts';
import { contentHash, listDir } from './fsutil.ts';
import { readHeartbeats } from './heartbeat.ts';
import type { ProjectStore } from './projectStore.ts';

/** How often the logs of the agents at work are looked at. Nothing runs while there are none. */
export const POLL_MS = 3000;
/** An agent is working while a heartbeat or a line in its log, or in a subagent's, is at most this old. */
export const WORKING_MS = 90_000;
/** An agent with no sign of life for this long is taken off the list. */
export const IDLE_DROP_MS = 5 * 60_000;
/**
 * A session counts as working on this project while its latest command here is at most this old. A long
 * session moves on to other work, and its log alone does not say what that work is about.
 */
export const ENGAGED_MS = 10 * 60_000;
/** Without a session id, a log belongs to a command if it was written no longer than this before it. */
export const MATCH_MS = 20_000;
/** Heartbeat files older than this are deleted. */
const PRUNE_MS = 24 * 60 * 60_000;

const HEAD_BYTES = 256 * 1024;
const TAIL_BYTES = 16 * 1024;
/** A Claude Code log has many small lines of its own bookkeeping after the last message, so more of its end is read. */
const CLAUDE_TAIL_BYTES = 64 * 1024;
/** How many day folders of Codex sessions are searched for a session by its id. */
const CODEX_SEARCH_DAYS = 30;
/** Subagents, and sessions without an id, are looked for in the newest day folders only. */
const CODEX_RECENT_DAYS = 2;
const RETRY_MISSING_MS = 30_000;
const DEBOUNCE_MS = 150;

export interface PresenceSettings {
  /** Where Claude Code keeps its files: `<home>/.claude`, or CLAUDE_CONFIG_DIR. */
  claudeHome: string;
  /** Where Codex keeps its files: `<home>/.codex`, or CODEX_HOME. */
  codexHome: string;
  pollMs: number;
  workingMs: number;
  idleDropMs: number;
  engagedMs: number;
}

export function presenceSettings(over: Partial<PresenceSettings> = {}): PresenceSettings {
  return {
    claudeHome: process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'),
    codexHome: process.env.CODEX_HOME || path.join(os.homedir(), '.codex'),
    pollMs: POLL_MS, workingMs: WORKING_MS, idleDropMs: IDLE_DROP_MS, engagedMs: ENGAGED_MS,
    ...over,
  };
}

/** A session log that a heartbeat was traced to. */
interface LogRef { kind: 'claude' | 'codex'; file: string; session: string }

/** What a session log says, as of now. */
interface LogState {
  /** When the session's own log was last written. */
  at: number;
  /** Its last line closes the turn: the agent has stopped and waits for the user. */
  ended: boolean;
  /** Its last message leaves the turn open: the agent is in the middle of a step, however long the log stays still. */
  open: boolean;
  /** Its subagents that have not finished, with when each last wrote. */
  helpers: { description: string; at: number }[];
}

/** The first line of a Codex log. */
interface CodexHead { session: string; cwd: string; role: 'user' | 'subagent' | 'other'; label: string }

/** When a file was last written; undefined when it is not there or cannot be looked at just now. */
function mtimeOf(file: string): number | undefined {
  try { return fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs; }
  catch { return undefined; }
}
const oneLine = (v: unknown, max = 120): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const isCodexLog = (name: string): boolean => name.startsWith('rollout-') && name.endsWith('.jsonl');

function readPart(file: string, bytes: number, from: 'start' | 'end'): string {
  const fd = fs.openSync(file, 'r');
  try {
    const { size } = fs.fstatSync(fd);
    const buffer = Buffer.alloc(Math.min(size, bytes));
    const read = fs.readSync(fd, buffer, 0, buffer.length, from === 'start' ? 0 : size - buffer.length);
    return buffer.toString('utf8', 0, read);
  } finally { fs.closeSync(fd); }
}

const normal = (dir: string): string => {
  const full = path.resolve(dir.replace(/^\\\\\?\\/, ''));
  return process.platform === 'win32' ? full.toLowerCase() : full;
};
/** One folder is the other, or lies inside it. */
function related(a: string, b: string): boolean {
  const within = (outer: string, inner: string): boolean => {
    const rel = path.relative(outer, inner);
    return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
  };
  const [x, y] = [normal(a), normal(b)];
  return within(x, y) || within(y, x);
}
/** The folder and the folders it lies in, without the root of the drive. */
function withParents(dir: string): string[] {
  const out: string[] = [];
  for (let at = path.resolve(dir); path.dirname(at) !== at; at = path.dirname(at)) out.push(at);
  return out;
}
/** The name Claude Code gives the folder of the sessions started in `dir`. */
const claudeFolder = (dir: string): string => dir.replace(/[^a-zA-Z0-9]/g, '-').toLowerCase();

function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; }
  catch (err) { return (err as NodeJS.ErrnoException).code !== 'ESRCH'; }
}

/** Finds and reads the session logs. Everything it remembers is dropped by forget(). */
class AgentLogs {
  private readonly settings: PresenceSettings;
  private readonly found = new Map<string, string>();        // "<kind>:<session>" -> its log
  private readonly missing = new Map<string, number>();      // the same -> when it was last looked for in vain
  private readonly bound = new Map<string, LogRef>();        // heartbeat file -> the log it was traced to
  private readonly metas = new Map<string, { stamp: number; description: string; finished: boolean }>();
  private readonly heads = new Map<string, CodexHead | null>();
  private readonly ends = new Map<string, { stamp: number; ended: boolean }>();
  private readonly turns = new Map<string, { stamp: number; turn: 'open' | 'ended' | 'unknown' }>();

  constructor(settings: PresenceSettings) { this.settings = settings; }

  forget(): void {
    for (const map of [this.found, this.missing, this.bound, this.metas, this.heads, this.ends, this.turns]) map.clear();
  }

  /** The log of the session a heartbeat came from, if there is one. `dirs`: the folders the commands work in. */
  resolve(key: string, beat: Heartbeat, dirs: string[]): LogRef | undefined {
    const at = Date.parse(beat.at);
    const known = this.bound.get(key);
    // A name without a session id may be used by one session after another.
    if (known && (beat.session || (mtimeOf(known.file) ?? 0) >= at - MATCH_MS)) return known;
    let ref: LogRef | undefined;
    if (!beat.session) ref = this.match(beat.kind, at, dirs);
    else if (beat.kind === 'claude') {
      const file = this.lookUp(`claude:${beat.session}`, () => this.findClaudeLog(beat.session!));
      ref = file ? { kind: 'claude', file, session: beat.session } : undefined;
    } else if (beat.kind === 'codex') {
      let session = beat.session;
      let file = this.findCodexLog(session);
      const head = file && this.codexHead(file);
      // An older Codex names only the thread. A subagent's thread leads to the session that started it.
      if (head && head.role === 'subagent' && head.session !== session) { session = head.session; file = this.findCodexLog(session); }
      ref = file ? { kind: 'codex', file, session } : undefined;
    }
    if (ref) this.bound.set(key, ref);
    else this.bound.delete(key);
    return ref;
  }

  state(ref: LogRef, now: number): LogState | undefined {
    return ref.kind === 'claude' ? this.claudeState(ref.file, now) : this.codexState(ref, now);
  }

  private lookUp(key: string, find: () => string | undefined): string | undefined {
    const known = this.found.get(key);
    if (known) return known;
    if (Date.now() - (this.missing.get(key) ?? 0) < RETRY_MISSING_MS) return undefined;
    const file = find();
    if (file) this.found.set(key, file);
    else this.missing.set(key, Date.now());
    return file;
  }

  // ───────────── Claude Code ─────────────

  private findClaudeLog(session: string): string | undefined {
    const root = path.join(this.settings.claudeHome, 'projects');
    for (const folder of listDir(root)) {
      const file = path.join(root, folder.name, `${session}.jsonl`);
      if (folder.isDirectory() && fs.existsSync(file)) return file;
    }
    return undefined;
  }

  private claudeState(file: string, now: number): LogState | undefined {
    const at = mtimeOf(file);
    if (at === undefined) return undefined;
    const dir = path.join(file.slice(0, -'.jsonl'.length), 'subagents');
    const helpers: LogState['helpers'] = [];
    for (const entry of listDir(dir)) {
      if (!entry.isFile() || !entry.name.startsWith('agent-') || !entry.name.endsWith('.jsonl')) continue;
      const log = path.join(dir, entry.name);
      const written = mtimeOf(log);
      if (written === undefined || now - written > this.settings.idleDropMs) continue;
      const meta = this.claudeMeta(`${log.slice(0, -'.jsonl'.length)}.meta.json`);
      if (!meta.finished) helpers.push({ description: meta.description, at: written });
    }
    const turn = this.claudeTurn(file, at);
    return { at, ended: turn === 'ended', open: turn === 'open', helpers };
  }

  /**
   * Where a Claude Code session stands, from the last message near the end of its log. Only the kind of each line
   * and the reason the model stopped are looked at, never what was said. A message from the user, or one from the
   * model that calls a tool, leaves the turn open: a long command or a long thought is still work. A message the
   * model ended on its own closes the turn. With no message in what is read, the log's age decides as before.
   */
  private claudeTurn(file: string, stamp: number): 'open' | 'ended' | 'unknown' {
    const known = this.turns.get(file);
    if (known && known.stamp === stamp) return known.turn;
    let turn: 'open' | 'ended' | 'unknown' = 'unknown';
    try {
      const lines = readPart(file, CLAUDE_TAIL_BYTES, 'end').trimEnd().split('\n');
      for (let i = lines.length - 1; i >= 0 && turn === 'unknown'; i--) {
        let line: unknown;
        try { line = JSON.parse(lines[i]); } catch { continue; } // cut off at the start of what was read, or still being written
        if (!isRecord(line) || line.isSidechain === true || !isRecord(line.message)) continue;
        if (line.type === 'user') turn = 'open';
        else if (line.type === 'assistant') {
          const stop = line.message.stop_reason;
          turn = stop === undefined || stop === null || stop === 'tool_use' || stop === 'pause_turn' ? 'open' : 'ended';
        }
      }
    } catch { /* the log cannot be read: its age decides */ }
    this.turns.set(file, { stamp, turn });
    return turn;
  }

  /** The small file beside a subagent's log: what it was started to do, and whether it has finished. */
  private claudeMeta(file: string): { description: string; finished: boolean } {
    const stamp = mtimeOf(file) ?? 0;
    const known = this.metas.get(file);
    if (known && known.stamp === stamp) return known;
    let [description, finished] = ['', false];
    try {
      const meta: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (isRecord(meta)) [description, finished] = [oneLine(meta.description) || oneLine(meta.agentType), meta.finished === true];
    } catch { /* no meta file, or it is being written: the log's own time still counts */ }
    const next = { stamp, description: description || 'A helper', finished };
    this.metas.set(file, next);
    return next;
  }

  // ───────────── Codex ─────────────

  /** The newest day folders of the Codex sessions, newest first. */
  private codexDays(limit: number): string[] {
    const numbered = (dir: string): string[] => listDir(dir).filter((d) => d.isDirectory() && /^\d+$/.test(d.name)).map((d) => path.join(dir, d.name)).sort().reverse();
    const days: string[] = [];
    for (const year of numbered(path.join(this.settings.codexHome, 'sessions'))) {
      for (const month of numbered(year)) {
        for (const day of numbered(month)) {
          days.push(day);
          if (days.length >= limit) return days;
        }
      }
    }
    return days;
  }

  /** A thread's log carries the thread's id at the end of its name. A session's own thread has the session's id. */
  private findCodexLog(thread: string): string | undefined {
    return this.lookUp(`codex:${thread}`, () => {
      for (const day of this.codexDays(CODEX_SEARCH_DAYS)) {
        const hit = listDir(day).find((f) => f.isFile() && isCodexLog(f.name) && f.name.endsWith(`-${thread}.jsonl`));
        if (hit) return path.join(day, hit.name);
      }
      return undefined;
    });
  }

  /** The first line of a Codex log never changes, so it is read once. */
  private codexHead(file: string): CodexHead | undefined {
    const known = this.heads.get(file);
    if (known !== undefined) return known ?? undefined;
    let head: CodexHead | null = null;
    try {
      const first: unknown = JSON.parse(readPart(file, HEAD_BYTES, 'start').split('\n', 1)[0]);
      const meta = isRecord(first) && first.type === 'session_meta' && isRecord(first.payload) ? first.payload : undefined;
      if (meta) {
        const source = isRecord(meta.source) && isRecord(meta.source.subagent) ? meta.source.subagent : undefined;
        const spawn = source && isRecord(source.thread_spawn) ? source.thread_spawn : undefined;
        head = {
          session: oneLine(meta.session_id) || oneLine(meta.id),
          cwd: typeof meta.cwd === 'string' ? meta.cwd : '',
          // Besides the user's own threads and the subagents they start, Codex keeps threads of its own (reviews of what an agent asks to do).
          role: spawn || meta.thread_source === 'subagent' ? 'subagent' : source || (typeof meta.thread_source === 'string' && meta.thread_source !== 'user') ? 'other' : 'user',
          label: oneLine(spawn?.agent_nickname) || oneLine(spawn?.agent_role) || 'A helper',
        };
      }
    } catch { /* not a session log, or its first line is longer than what is read */ }
    this.heads.set(file, head);
    return head ?? undefined;
  }

  /** Codex closes a turn with one short line. While that is the last line, the agent is not working. */
  private codexEnded(file: string, stamp: number): boolean {
    const known = this.ends.get(file);
    if (known && known.stamp === stamp) return known.ended;
    let ended = false;
    try {
      const last: unknown = JSON.parse(readPart(file, TAIL_BYTES, 'end').trimEnd().split('\n').at(-1) ?? '');
      const type = isRecord(last) && last.type === 'event_msg' && isRecord(last.payload) ? last.payload.type : undefined;
      ended = type === 'task_complete' || type === 'turn_complete' || type === 'turn_aborted';
    } catch { /* the last line is long, or still being written: the agent is at work */ }
    this.ends.set(file, { stamp, ended });
    return ended;
  }

  private codexState(ref: LogRef, now: number): LogState | undefined {
    const at = mtimeOf(ref.file);
    if (at === undefined) return undefined;
    const helpers: LogState['helpers'] = [];
    for (const day of this.codexDays(CODEX_RECENT_DAYS)) {
      for (const entry of listDir(day)) {
        const log = path.join(day, entry.name);
        if (!entry.isFile() || !isCodexLog(entry.name) || log === ref.file) continue;
        const written = mtimeOf(log);
        if (written === undefined || now - written > this.settings.idleDropMs) continue;
        const head = this.codexHead(log);
        if (head?.role === 'subagent' && head.session === ref.session && !this.codexEnded(log, written)) helpers.push({ description: head.label, at: written });
      }
    }
    return { at, ended: this.codexEnded(ref.file, at), open: false, helpers };
  }

  // ───────────── without a session id ─────────────

  /** The newest log written around a command, by a session whose working folder holds one of `dirs` or lies inside one. */
  private match(kind: AgentKind, at: number, dirs: string[]): LogRef | undefined {
    let best: { ref: LogRef; written: number } | undefined;
    const offer = (ref: LogRef, written: number | undefined): void => {
      if (written !== undefined && written >= at - MATCH_MS && (!best || written > best.written)) best = { ref, written };
    };
    if (kind !== 'codex') {
      const root = path.join(this.settings.claudeHome, 'projects');
      const holding = new Set(dirs.flatMap(withParents).map(claudeFolder));
      const inside = dirs.map((dir) => `${claudeFolder(path.resolve(dir))}-`);
      for (const folder of listDir(root)) {
        const name = folder.name.toLowerCase();
        if (!folder.isDirectory() || !(holding.has(name) || inside.some((start) => name.startsWith(start)))) continue;
        for (const entry of listDir(path.join(root, folder.name))) {
          if (!entry.isFile() || !entry.name.endsWith('.jsonl')) continue;
          const file = path.join(root, folder.name, entry.name);
          offer({ kind: 'claude', file, session: entry.name.slice(0, -'.jsonl'.length) }, mtimeOf(file));
        }
      }
    }
    if (kind !== 'claude') {
      for (const day of this.codexDays(CODEX_RECENT_DAYS)) {
        for (const entry of listDir(day)) {
          if (!entry.isFile() || !isCodexLog(entry.name)) continue;
          const file = path.join(day, entry.name);
          const written = mtimeOf(file);
          if (written === undefined || written < at - MATCH_MS) continue;
          const head = this.codexHead(file);
          if (head?.role === 'user' && head.cwd && dirs.some((dir) => related(head.cwd, dir))) offer({ kind: 'codex', file, session: head.session }, written);
        }
      }
    }
    return (best as { ref: LogRef } | undefined)?.ref;
  }
}

/** Keeps the list of agents at work on one open project and tells the browser when it changes. */
export class PresenceTracker {
  private readonly store: ProjectStore;
  private readonly settings: PresenceSettings;
  private readonly logs: AgentLogs;
  /** Where the commands of an agent on this project run: the project itself and the app they are started from. */
  private readonly dirs: string[];
  private readonly beats = new Map<string, Heartbeat>();   // heartbeat file -> what it held at the last look
  private agents: AgentPresence[] = [];
  private sent = '[]';
  private poll: NodeJS.Timeout | undefined;
  private soon: NodeJS.Timeout | undefined;
  private closed = false;
  private failure = '';

  constructor(store: ProjectStore, settings: PresenceSettings) {
    this.store = store;
    this.settings = settings;
    this.logs = new AgentLogs(settings);
    this.dirs = [store.dir, APP_ROOT];
    store.onHeartbeat(() => {
      if (this.closed) return;
      clearTimeout(this.soon);
      this.soon = setTimeout(() => this.refresh(), DEBOUNCE_MS).unref();
    });
    this.refresh(); // agents may have been at work before the project was opened
  }

  list(): AgentPresence[] { return this.agents; }

  close(): void {
    this.closed = true;
    clearTimeout(this.poll);
    clearTimeout(this.soon);
  }

  /** Works the list out afresh, announces it if it changed, and looks again in a while if anyone may be at work. */
  private refresh(): void {
    if (this.closed) return;
    clearTimeout(this.poll);
    let next = this.agents; // kept as it is if a folder cannot be read this time
    let watching = true;
    try {
      const now = Date.now();
      const beats = readHeartbeats(this.store.dir, this.settings.engagedMs, PRUNE_MS, this.beats, now);
      watching = beats.length > 0;
      const bySession = new Map<string, { agent: AgentPresence; at: number }>();
      for (const { file, heartbeat } of beats) {
        const seen = this.presenceOf(file, heartbeat, now);
        // Two heartbeat files can lead to one session: a command that ran without the session id, and one with it.
        const other = seen && bySession.get(seen.session);
        if (seen && !(other && other.at >= seen.at)) bySession.set(seen.session, seen);
      }
      // Working agents first, then by name, so that a row does not jump each time its agent runs a command.
      next = [...bySession.values()]
        .sort((a, b) => Number(b.agent.state === 'working') - Number(a.agent.state === 'working') || a.agent.name.localeCompare(b.agent.name) || b.at - a.at)
        .map((x) => x.agent);
      this.failure = '';
    } catch (err) {
      // The message of a file error names the file, and the names of the user's logs are not for the console.
      const failure = (err as NodeJS.ErrnoException).code ?? 'unexpected error';
      if (failure !== this.failure) console.error(`[plotbadger] could not tell which agents are at work (${failure})`);
      this.failure = failure;
    }
    if (!watching) this.logs.forget();
    const text = JSON.stringify(next);
    if (text !== this.sent) {
      this.sent = text;
      this.agents = next;
      this.store.broadcast({ type: 'presence', agents: next });
    }
    if (watching) this.poll = setTimeout(() => this.refresh(), this.settings.pollMs).unref();
  }

  /** One agent, or nothing when it has gone or has been silent for too long. `session` tells two agents apart. */
  private presenceOf(file: string, beat: Heartbeat, now: number): { agent: AgentPresence; at: number; session: string } | undefined {
    if (beat.pid && !isAlive(beat.pid)) return undefined;
    const { workingMs, idleDropMs } = this.settings;
    const at = Date.parse(beat.at);
    const ref = this.logs.resolve(file, beat, this.dirs);
    const log = ref && this.logs.state(ref, now);
    const helpers = log?.helpers ?? [];
    const seen = Math.max(at, log?.at ?? 0, ...helpers.map((h) => h.at));
    // In the middle of a step the log can stay still for minutes: a build, a test run, a long thought.
    // An agent that says it has finished is idle from then on, whatever its log goes on to do for other work.
    const finished = beat.cmd === 'done' && beat.ok;
    const midStep = !finished && !!log?.open && now - log.at <= this.settings.engagedMs;
    if (!midStep && now - seen > idleDropMs) return undefined;
    // What still counts as work: the command, unless the turn ended after it; the log, unless it ends with a closed turn; the subagents.
    const signs = [...(log?.ended && log.at >= at ? [] : [at]), ...(log && !log.ended ? [log.at] : []), ...helpers.map((h) => h.at)];
    const working = !finished && (midStep || signs.some((t) => now - t <= workingMs));
    const kind = ref?.kind ?? beat.kind;
    return {
      at,
      session: ref?.file ?? file,
      agent: {
        key: contentHash(ref?.file ?? file),
        name: agentName(beat.actor, kind),
        kind,
        state: working ? 'working' : 'idle',
        ...(beat.task ? { task: beat.task } : {}),
        last: describeHeartbeat(beat),
        ...(beat.id ? { entry: beat.id } : {}),
        at: beat.at,
        ...(working ? {} : { idleSince: new Date(seen).toISOString() }),
        subagents: helpers.map((h) => ({ description: h.description, working: now - h.at <= workingMs })),
      },
    };
  }
}
