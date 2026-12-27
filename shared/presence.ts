// Agents at work on a project: the heartbeat a `badger` command leaves, and what it says in plain words.
// The CLI writes heartbeats (server/heartbeat.ts); the server turns them into AgentPresence (server/presence.ts).

import type { AgentKind } from './types.ts';
import { isRecord } from './validate.ts';

/** What one `badger` command did, left in `.badger/presence/` for a running server to pick up. */
export interface Heartbeat {
  v: 1;
  at: string;          // when the command finished
  actor: string;       // "agent" or "agent:<name>", as the change itself is attributed
  kind: AgentKind;
  session?: string;    // the agent's own session id; subagents share their parent's
  thread?: string;     // Codex only: the thread that ran the command, when it differs from the session
  pid?: number;        // the agent's process, when its environment names one
  task?: string;
  cmd: string;         // the command: "set", "get", "export" …
  ok: boolean;         // false when the command ended with an error
  id?: string;         // the entry it worked on
  name?: string;       // that entry's name (for "list": the collection)
  other?: string;      // the second entry of "merge" and "link"
  count?: number;      // how many entries it read or listed
  dry?: boolean;       // it only showed what would happen
}

const SESSION = /^[\w.-]{1,120}$/;

/** A heartbeat read back from disk, or undefined when the file does not hold one. */
export function parseHeartbeat(value: unknown): Heartbeat | undefined {
  if (!isRecord(value) || value.v !== 1) return undefined;
  const text = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
  const { at, actor, kind, cmd } = value;
  if (typeof at !== 'string' || Number.isNaN(Date.parse(at)) || typeof actor !== 'string' || typeof cmd !== 'string') return undefined;
  const id = (v: unknown): string | undefined => (typeof v === 'string' && SESSION.test(v) ? v : undefined);
  return {
    v: 1, at, actor: actor.slice(0, 90), cmd: cmd.slice(0, 40), ok: value.ok !== false,
    kind: kind === 'claude' || kind === 'codex' ? kind : 'other',
    session: id(value.session), thread: id(value.thread),
    pid: typeof value.pid === 'number' && Number.isInteger(value.pid) && value.pid > 0 ? value.pid : undefined,
    task: text(value.task, 200), id: text(value.id, 120), name: text(value.name, 200), other: text(value.other, 200),
    count: typeof value.count === 'number' && Number.isFinite(value.count) ? value.count : undefined,
    dry: value.dry === true,
  };
}

/** The name to show for an agent: what it passed as --as, or else the kind of agent it is. */
export function agentName(actor: string, kind: AgentKind): string {
  const name = actor.startsWith('agent:') ? actor.slice(6).trim() : '';
  return name || (kind === 'claude' ? 'Claude' : kind === 'codex' ? 'Codex' : 'An agent');
}

/** What a command did, as the start of a sentence: "Changed The forest", "Read 3 entries". */
export function describeHeartbeat(beat: Heartbeat): string {
  const entry = beat.name || beat.id || 'an entry';
  const other = beat.other || 'another entry';
  const n = beat.count ?? 0;
  const entries = n === 1 ? '1 entry' : `${n} entries`;
  if (!beat.ok) {
    switch (beat.cmd) {
      case 'new': return 'Tried to add an entry, and nothing was saved';
      case 'set': case 'link': case 'note': return `Tried to change ${entry}, and nothing was saved`;
      case 'rm': return `Tried to delete ${entry}, and nothing was deleted`;
      case 'merge': return `Tried to merge ${other} into ${entry}, and nothing was changed`;
      default: return `Ran "${beat.cmd}", which ended with an error`;
    }
  }
  switch (beat.cmd) {
    case 'done': return 'Finished';
    case 'status': return 'Read the state of the project';
    case 'activity': return 'Read the list of recent changes';
    case 'requests': return n ? `Read ${n === 1 ? '1 request' : `${n} requests`}` : 'Looked for open requests';
    case 'list': return beat.name ? `Listed the ${beat.name}` : 'Listed a collection';
    case 'search': return 'Searched the project';
    case 'check': return 'Ran the checks';
    case 'get': return `Read ${entry}`;
    case 'refs': return `Looked up what ${entry} is connected to`;
    case 'export': return n === 1 && beat.name ? `Read ${beat.name}` : `Read ${entries}`;
    case 'new': case 'unknown': return `Added ${entry}`;
    case 'set': return `Changed ${entry}`;
    case 'note': return `Left a note on ${entry}`;
    case 'link': return `Linked ${entry} to ${other}`;
    case 'rm': return `Deleted ${entry}`;
    case 'merge': return beat.dry ? `Looked at what merging ${other} into ${entry} would do` : `Merged ${other} into ${entry}`;
    case 'snapshot': return 'Took a snapshot of the project';
    default: return `Ran "${beat.cmd}"`;
  }
}
