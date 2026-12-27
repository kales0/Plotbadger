// The sign at the foot of the sidebar that an agent is at work on the open project: the busy badger, writing in
// its journal, with what the agents are doing coming up as its thoughts.
//
// The server works out who is at work (server/presence.ts) and sends the list; this file only shows it.
// Nothing is drawn while no agent is working. To change how the sign looks, replace AgentSign: it is given the
// line that says who is working and the thought on show, and draws them. When it shows, what it says and the list
// behind a click stay as they are.

import { useEffect, useRef } from 'react';
import type { AgentPresence as Agent } from '../../shared/types.ts';
import { useNow } from '../lib/hooks.ts';
import { useBadger } from '../lib/store.ts';
import { cx, plural, timeAgo } from '../lib/util.ts';
import { Popover, usePopover } from '../ui/Popover.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import { BusyBadger } from './BusyBadger.tsx';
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
 * The drawn part. In the wide sidebar: the badger at work, a thought bubble over it while there is something to
 * say, and under it who is working. Collapsed: a dot that pulses, on the mascot.
 */
function AgentSign({ narrow, line, thought }: { narrow: boolean; line: string; thought: string | null }) {
  if (narrow) return <span className="nav-agents-dot" aria-hidden="true" />;
  return (
    <>
      <span className="nav-badger">
        {/* Keyed by its text, so each new thought comes up afresh. */}
        {thought && <span key={thought} className="nav-thought" aria-hidden="true"><span className="nav-thought-text">{thought}</span></span>}
        <BusyBadger />
      </span>
      <span className="nav-agents-line">{line}</span>
    </>
  );
}

interface Seen { at: string; task?: string; helpers: string[] }

/**
 * What the agents are doing, as thoughts for the badger: an agent's task when it starts or changes, what each of
 * its commands did, and each helper it starts. With several agents at work a thought says whose it is.
 */
function useAgentThoughts(working: Agent[], shown: boolean): string | null {
  const { thought, think, clear } = useThoughts();
  const seen = useRef(new Map<string, Seen>());
  useEffect(() => {
    if (!shown) { seen.current.clear(); clear(); return; }
    const whose = (a: Agent, text: string) => (working.length > 1 ? `${a.name}: ${text}` : text);
    for (const a of working) {
      const was = seen.current.get(a.key);
      const helpers = a.subagents.filter((h) => h.working).map((h) => h.description);
      if (!was) think(whose(a, a.task || a.last));
      else {
        if (a.task && a.task !== was.task) think(whose(a, a.task));
        if (a.at !== was.at) think(whose(a, a.last));
        for (const h of helpers) if (!was.helpers.includes(h)) think(whose(a, `A helper started: ${h}`));
      }
      seen.current.set(a.key, { at: a.at, task: a.task, helpers });
    }
    for (const key of [...seen.current.keys()]) if (!working.some((a) => a.key === key)) seen.current.delete(key);
  }, [working, shown, think, clear]);
  return thought;
}

/** Every agent the server lists, the ones that have gone quiet included. */
function AgentList({ agents }: { agents: Agent[] }) {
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

/** `narrow`: the sidebar is collapsed, so only the dot is drawn, over the mascot. */
export function AgentPresence({ narrow }: { narrow: boolean }) {
  const agents = useBadger((s) => s.presence);
  const connected = useBadger((s) => s.connected);
  const pop = usePopover();
  const working = agents.filter((a) => a.state === 'working');
  const shown = connected && working.length > 0;
  const { close } = pop;
  useEffect(() => { if (!shown) close(); }, [shown, close]);
  const thought = useAgentThoughts(working, shown && !narrow);
  if (!shown) return null;

  const line = headline(working);
  const task = working.find((a) => a.task)?.task;
  const full = task ? `${line}. Task: ${task}` : line;
  return (
    <>
      <button type="button" className={cx('nav-agents', narrow ? 'is-narrow' : 'is-wide')} aria-label={`${full}. Show the agents`} {...(narrow ? tipProps(full) : {})} {...pop.trigger}>
        <AgentSign narrow={narrow} line={line} thought={thought} />
      </button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} placement={narrow ? 'right-start' : 'top-start'} width="21rem" label="Agents working on this project">
        <AgentList agents={agents} />
      </Popover>
    </>
  );
}
