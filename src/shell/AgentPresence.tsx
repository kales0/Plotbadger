// The sign at the foot of the sidebar that an agent is at work on the open project: the busy badger, writing in
// its journal, with what the agents are doing coming up as its thoughts.
//
// The server works out who is at work (server/presence.ts) and sends the list; this file only shows it.
// Nothing is drawn until an agent has worked on the project. To change how the sign looks, replace AgentSign: it is given the
// line that says who is working and the thought on show, and draws them. What the agents do is written down in
// agentFeed.ts; a click on the sign opens it in full (AgentFeedView.tsx).

import { useEffect, useRef } from 'react';
import type { AgentPresence as Agent } from '../../shared/types.ts';
import { useNow } from '../lib/hooks.ts';
import { useBadger } from '../lib/store.ts';
import { cx, plural, timeAgo } from '../lib/util.ts';
import { tipProps } from '../ui/Tooltip.tsx';
import { BusyBadger } from './BusyBadger.tsx';
import { openAgentFeed, useAgentFeed } from './agentFeed.ts';
import { useThoughts } from './thoughts.ts';

const KIND: Record<Agent['kind'], string> = { claude: 'Claude Code', codex: 'Codex', other: '' };

/** "claude is working", "claude and 2 helpers are working", "2 agents are working". */
function headline(working: Agent[]): string {
  const helpers = working.reduce((n, a) => n + a.subagents.filter((s) => s.working).length, 0);
  const who = working.length === 1 ? working[0].name : `${working.length} agents`;
  const several = working.length > 1 || helpers > 0;
  return `${who}${helpers ? ` and ${plural(helpers, 'helper')}` : ''} ${several ? 'are' : 'is'} working`;
}

/**
 * The drawn part. In the wide sidebar: the badger, at work or asleep, a thought bubble over it while there is
 * something to say, and under it who is working. Collapsed: a dot that pulses, on the mascot.
 */
function AgentSign({ narrow, asleep, line, thought }: { narrow: boolean; asleep: boolean; line: string; thought: string | null }) {
  if (narrow) return <span className="nav-agents-dot" aria-hidden="true" />;
  return (
    <>
      <span className="nav-badger">
        {/* Keyed by its text, so each new thought comes up afresh. */}
        {thought && <span key={thought} className="nav-thought" aria-hidden="true"><span className="nav-thought-text">{thought}</span></span>}
        <BusyBadger asleep={asleep} />
      </span>
      <span className="nav-agents-line">{line}</span>
    </>
  );
}

/** The newest lines of the feed, as thoughts for the badger. With several agents at work a thought says whose it is. */
function useAgentThoughts(several: boolean, shown: boolean): string | null {
  const { thought, think, clear } = useThoughts();
  const lines = useAgentFeed((s) => s.lines);
  const last = useRef(0);
  useEffect(() => {
    if (!shown) { clear(); last.current = lines[lines.length - 1]?.id ?? last.current; return; }
    for (const l of lines) if (l.id > last.current && l.thought) think(several ? `${l.agent}: ${l.text}` : l.text);
    last.current = lines[lines.length - 1]?.id ?? last.current;
  }, [lines, several, shown, think, clear]);
  return thought;
}

/** Every agent the server lists, the ones that have gone quiet included. */
export function AgentList({ agents }: { agents: Agent[] }) {
  const now = useNow(20_000);
  return (
    <div className="nav-agents-list">
      {agents.map((a) => (
        <div key={a.key} className="nav-agents-row">
          <div className="row">
            <span className={cx('nav-agents-dot', a.state !== 'working' && 'is-idle')} aria-hidden="true" />
            <span className="strong truncate grow">{a.name}</span>
            {KIND[a.kind] && <span className="meta">{KIND[a.kind]}</span>}
          </div>
          <p>{a.state === 'working' ? 'Working now.' : `Not working now. Last active ${timeAgo(a.idleSince ?? a.at, now)}.`}</p>
          <p>{a.last}, {timeAgo(a.at, now)}.</p>
          {a.task && <p className="muted">Task: {a.task}</p>}
          {a.subagents.length > 0 && (
            <ul className="nav-agents-helpers">
              {a.subagents.map((s, i) => (
                <li key={i} className="row">
                  <span className={cx('nav-agents-dot', !s.working && 'is-idle')} aria-hidden="true" />
                  <span className="grow">{s.description}</span>
                  <span className="meta">{s.working ? 'Helper, working' : 'Helper, waiting'}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * The badger is on show once an agent has worked on this project since it was opened: writing while one is at work,
 * asleep when the last one has finished or gone quiet, awake again when one starts. Before that nothing is drawn.
 * `narrow`: the sidebar is collapsed, so only a dot is drawn, over the mascot, while an agent is working. A click
 * opens the feed of what the agents do.
 */
export function AgentPresence({ narrow }: { narrow: boolean }) {
  const agents = useBadger((s) => s.presence);
  const connected = useBadger((s) => s.connected);
  const seen = useAgentFeed((s) => s.seen);
  // The agent that worked last: asleep, the badger says that one is idle, since the author rarely changes agents mid-session.
  const last = useAgentFeed((s) => s.lastAgent);
  const working = agents.filter((a) => a.state === 'working');
  const awake = connected && working.length > 0;
  const shown = narrow ? awake : connected && seen;
  const thought = useAgentThoughts(working.length > 1, awake && !narrow);
  if (!shown) return null;

  const line = awake ? headline(working) : last ? `${last} is idle` : 'No agent is working now';
  const task = working.find((a) => a.task)?.task;
  const full = task ? `${line}. Task: ${task}` : line;
  return (
    <button type="button" className={cx('nav-agents', narrow ? 'is-narrow' : 'is-wide')} aria-label={`${full}. Show what the agents have done`} {...(narrow ? tipProps(full) : {})} onClick={openAgentFeed}>
      <AgentSign narrow={narrow} asleep={!awake} line={line} thought={awake ? thought : null} />
    </button>
  );
}
