// What the agents working on the open project have done, one line each, for as long as the project stays open:
// an agent starting, its task when it names one, what each of its commands did, each helper it starts, and its
// stopping. The busy badger thinks the lines one at a time; the full view behind a click on it lists them all.

import { useEffect, useRef } from 'react';
import { create } from 'zustand';
import type { AgentPresence } from '../../shared/types.ts';
import { useBadger } from '../lib/store.ts';

export interface FeedLine {
  id: number;
  at: string;       // when the line was written down
  agent: string;    // the agent's name
  text: string;
  /** The entry the line is about, when it is about one: the feed shows it as something to click through to. */
  entry?: string;
  /** Said by the badger as a thought. A line about an agent stopping is not: the badger has gone by then. */
  thought: boolean;
}

/** The newest lines kept. Older ones fall away. */
export const FEED_MAX = 300;

/**
 * `seen`: an agent has been at work on this project since it was opened. The badger is on show from then on.
 * `lastAgent`: the name of the agent that worked last, kept after the server has dropped it from its list.
 */
export const useAgentFeed = create<{ lines: FeedLine[]; open: boolean; seen: boolean; lastAgent?: string }>(() => ({ lines: [], open: false, seen: false }));
export const openAgentFeed = (): void => useAgentFeed.setState({ open: true });
export const closeAgentFeed = (): void => useAgentFeed.setState({ open: false });

let next = 1;

interface Seen { name: string; at: string; task?: string; helpers: string[] }

/** The fields of an agent these lines are made from. */
type Agent = Pick<AgentPresence, 'key' | 'name' | 'state' | 'task' | 'last' | 'at' | 'entry' | 'subagents'>;

/** The lines that follow from how the list of agents changed. `seen` is brought up to date. */
export function feedLines(agents: Agent[], seen: Map<string, Seen>): Omit<FeedLine, 'id' | 'at'>[] {
  const out: Omit<FeedLine, 'id' | 'at'>[] = [];
  const say = (agent: string, text: string, entry?: string, thought = true) => out.push({ agent, text, thought, ...(entry ? { entry } : {}) });
  const working = agents.filter((a) => a.state === 'working');
  for (const a of working) {
    const was = seen.get(a.key);
    const helpers = a.subagents.filter((h) => h.working).map((h) => h.description);
    // A task named with a command is about the entry that command worked on.
    if (!was) {
      say(a.name, a.task || 'Started working.', a.task ? a.entry : undefined);
      say(a.name, a.last, a.entry);
    } else {
      if (a.task && a.task !== was.task) say(a.name, a.task, a.at !== was.at ? a.entry : undefined);
      if (a.at !== was.at) say(a.name, a.last, a.entry);
      for (const h of helpers) if (!was.helpers.includes(h)) say(a.name, `A helper started: ${h}`);
    }
    seen.set(a.key, { name: a.name, at: a.at, task: a.task, helpers });
  }
  for (const [key, was] of [...seen]) {
    if (working.some((a) => a.key === key)) continue;
    // An agent that said so has finished; one that only went quiet has stopped.
    say(was.name, agents.find((a) => a.key === key)?.last === 'Finished' ? 'Finished.' : 'Stopped working.', undefined, false);
    seen.delete(key);
  }
  return out;
}

/** Follows the agents of the open project and writes down what they do. Mounted once, by the sidebar. */
export function useRecordAgents(): void {
  const agents = useBadger((s) => s.presence);
  const slug = useBadger((s) => s.slug);
  const seen = useRef(new Map<string, Seen>());
  // Another project has agents and a feed of its own.
  useEffect(() => { seen.current.clear(); useAgentFeed.setState({ lines: [], open: false, seen: false, lastAgent: undefined }); }, [slug]);
  useEffect(() => {
    if (agents.length) {
      const newest = [...agents].sort((a, b) => (a.at < b.at ? 1 : -1))[0].name;
      const now = useAgentFeed.getState();
      if (!now.seen || now.lastAgent !== newest) useAgentFeed.setState({ seen: true, lastAgent: newest });
    }
    const fresh = feedLines(agents, seen.current);
    if (!fresh.length) return;
    const at = new Date().toISOString();
    useAgentFeed.setState((s) => ({ lines: [...s.lines, ...fresh.map((l) => ({ ...l, id: next++, at }))].slice(-FEED_MAX) }));
  }, [agents]);
}
