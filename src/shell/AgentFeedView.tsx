// What the agents are doing, in full: every line of the feed as it comes in, newest first, beside the list of the
// agents and their helpers. It slides up over the page from a click on the busy badger; Back, Close, Escape and the
// browser's Back button return to the page.

import { useBadger } from '../lib/store.ts';
import { useBackCloses, useEscape } from '../lib/overlay.ts';
import { fullDate } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { AgentList } from './AgentPresence.tsx';
import { closeAgentFeed, useAgentFeed } from './agentFeed.ts';

const clock = (at: string): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Feed() {
  const lines = useAgentFeed((s) => s.lines);
  const agents = useBadger((s) => s.presence);
  useEscape(true, closeAgentFeed);
  useBackCloses(closeAgentFeed);
  const working = agents.filter((a) => a.state === 'working').length;
  return (
    <aside className="drawer agents" aria-label="What the agents are doing">
      <header className="row gap-2 agents-head">
        <Button size="sm" variant="ghost" icon="ArrowLeft" className="drawer-back" onClick={closeAgentFeed}>Back</Button>
        <h2 className="head">Agents at work</h2>
        <span className="meta">{working === 0 ? 'No agent is working now.' : working === 1 ? '1 agent is working now.' : `${working} agents are working now.`}</span>
        <span className="spacer" />
        <IconButton icon="X" label="Close (Esc)" onClick={closeAgentFeed} />
      </header>
      <div className="agents-body">
        <section className="agents-feed" aria-label="Updates, newest first">
          {lines.length === 0
            ? <p className="meta">Nothing has come in since this project was opened.</p>
            : (
              <ol className="agents-lines" aria-live="polite">
                {[...lines].reverse().map((l) => (
                  <li key={l.id} className="agents-line">
                    <time className="meta" dateTime={l.at} title={fullDate(l.at)}>{clock(l.at)}</time>
                    <span className="agents-who">{l.agent}</span>
                    <span className="agents-text">{l.text}</span>
                  </li>
                ))}
              </ol>
            )}
        </section>
        <section className="agents-list" aria-label="Agents">
          <h3 className="label">Agents</h3>
          {agents.length === 0 ? <p className="meta">No agent has worked on this project in the last few minutes.</p> : <AgentList agents={agents} />}
        </section>
      </div>
    </aside>
  );
}

export function AgentFeedView() {
  const open = useAgentFeed((s) => s.open);
  return open ? <Feed /> : null;
}
