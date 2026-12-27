// What the agents are doing, in full: every line of the feed as it comes in, newest first, beside the list of the
// agents and their helpers. A line about an entry names it as a chip that leads to it. It slides up over the page from a click on the busy badger; Back, Close, Escape and the
// browser's Back button return to the page.

import { useEffect, useRef } from 'react';
import { EntityChip } from '../entity/EntityChip.tsx';
import { PickContext } from '../entity/inPlace.ts';
import { showEntry } from '../lib/home.ts';
import { useRoute } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { useBackCloses, useEscape } from '../lib/overlay.ts';
import { asString, fullDate } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { AgentList } from './AgentPresence.tsx';
import { closeAgentFeed, useAgentFeed } from './agentFeed.ts';

/** A click on an entry named in the feed leaves the feed and goes to that entry on its own page. */
const goTo = (id: string): void => { closeAgentFeed(); showEntry(id); };

/**
 * A line of the feed. The entry it is about is a chip that leads to it: in the place of its name where the line
 * names it ("Changed The forest"), and after the line where it does not (a task). An entry deleted since is plain text.
 */
function LineText({ text, entry }: { text: string; entry?: string }) {
  const name = useBadger((s) => (entry ? asString(s.entities[entry]?.name) : ''));
  const there = useBadger((s) => !!entry && !!s.entities[entry]);
  if (!entry || !there) return <>{text}</>;
  let at = name ? text.lastIndexOf(name) : -1;
  // Only where the name stands as words of its own: "Red" is not named by "hundred".
  const letter = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);
  if (at >= 0 && (letter(text[at - 1]) || letter(text[at + name.length]))) at = -1;
  if (at < 0) return <>{text} <EntityChip id={entry} /></>;
  return <>{text.slice(0, at)}<EntityChip id={entry} />{text.slice(at + name.length)}</>;
}

const clock = (at: string): string => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function Feed() {
  const lines = useAgentFeed((s) => s.lines);
  const lastAgent = useAgentFeed((s) => s.lastAgent);
  const agents = useBadger((s) => s.presence);
  useEscape(true, closeAgentFeed);
  useBackCloses(closeAgentFeed);
  // It lies over one page. Going to another page, by the sidebar, a tab or a link, leaves it.
  const { slug, view, arg, sel } = useRoute();
  const here = `${slug}/${view}/${arg ?? ''}/${sel ?? ''}`;
  const openedOn = useRef(here);
  useEffect(() => { if (here !== openedOn.current) closeAgentFeed(); }, [here]);
  const working = agents.filter((a) => a.state === 'working').length;
  return (
    <aside className="drawer agents" aria-label="What the agents are doing">
      <header className="row gap-2 agents-head">
        <Button size="sm" variant="ghost" icon="ArrowLeft" className="drawer-back" onClick={closeAgentFeed}>Back</Button>
        <h2 className="head">Agents at work</h2>
        <span className="meta">{working === 0 ? (lastAgent ? `${lastAgent} is idle.` : 'No agent is working now.') : working === 1 ? '1 agent is working now.' : `${working} agents are working now.`}</span>
        <span className="spacer" />
        <IconButton icon="X" label="Close (Esc)" onClick={closeAgentFeed} />
      </header>
      <PickContext.Provider value={goTo}><div className="agents-body">
        <section className="agents-feed" aria-label="Updates, newest first">
          {lines.length === 0
            ? <p className="meta">Nothing has come in since this project was opened.</p>
            : (
              <ol className="agents-lines" aria-live="polite">
                {[...lines].reverse().map((l) => (
                  <li key={l.id} className="agents-line">
                    <time className="meta" dateTime={l.at} title={fullDate(l.at)}>{clock(l.at)}</time>
                    <span className="agents-who">{l.agent}</span>
                    <span className="agents-text"><LineText text={l.text} entry={l.entry} /></span>
                  </li>
                ))}
              </ol>
            )}
        </section>
        <section className="agents-list" aria-label="Agents">
          <h3 className="label">Agents</h3>
          {agents.length === 0 ? <p className="meta">No agent has worked on this project in the last few minutes.</p> : <AgentList agents={agents} />}
        </section>
      </div></PickContext.Provider>
    </aside>
  );
}

export function AgentFeedView() {
  const open = useAgentFeed((s) => s.open);
  return open ? <Feed /> : null;
}
