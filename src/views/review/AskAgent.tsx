// Leaving a request for an agent, and the flag that does it in place. Imports nothing from src/entity/index.ts,
// because the entry sheet and the editor show the flag too.

import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { usePlainText } from '../../entity/Markdown.tsx';
import { useNow } from '../../lib/hooks.ts';
import { createEntity, patchEntity, useBadger } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import { asString, asStrings, copyText, cx, fullDate, timeAgo } from '../../lib/util.ts';
import { Button, IconButton, Popover, TextArea, usePopover } from '../../ui/index.ts';
import './AskAgent.css';

/** What to tell an agent so that it picks the requests up. */
export const AGENT_SENTENCE = 'Check my open requests in Plotbadger (run ./badger requests) and do them.';

export type RequestState = 'open' | 'in-progress' | 'done' | 'dismissed';

/** Agents write this by hand; anything unknown still needs attention, so it counts as open. */
export function requestState(e: Entity): RequestState {
  if (e.status === 'cut') return 'dismissed';
  const s = asString(e.state).trim().toLowerCase().replace(/[\s_]+/g, '-');
  return s === 'in-progress' || s === 'done' || s === 'dismissed' ? s : 'open';
}

const isWaiting = (e: Entity): boolean => ['open', 'in-progress'].includes(requestState(e));

/** Short name for a request: the start of the ask, cut at a word. */
export function requestName(ask: string): string {
  const line = ask.replace(/\s+/g, ' ').trim();
  if (line.length <= 60) return line;
  const cut = line.slice(0, 60);
  return `${cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 59)}…`;
}

export function createRequest(ask: string, targets: string[]): Promise<Entity> {
  const summary = ask.trim();
  return createEntity('requests', { name: requestName(summary), summary, state: 'open', ...(targets.length ? { targets } : {}) });
}

export async function copyAgentSentence(): Promise<void> {
  const ok = await copyText(AGENT_SENTENCE);
  toast(ok ? 'Copied' : 'Could not reach the clipboard', { tone: ok ? 'ok' : 'error', detail: AGENT_SENTENCE, key: 'copy' });
}

/** Enter sends, Shift+Enter starts a new line. */
export const onSendKey = (send: () => void) => (e: KeyboardEvent<HTMLTextAreaElement>): void => {
  if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
  e.preventDefault();
  send();
};

/** Leaves a request about one entry; without a note it only asks to look at it. */
function flagEntry(id: string, note: string): Promise<Entity> {
  if (note.trim()) return createRequest(note, [id]);
  const name = asString(useBadger.getState().entities[id]?.name) || id;
  return createEntity('requests', { name: `Look at ${name}`, state: 'open', targets: [id] });
}

const NONE: Entity[] = [];
let flagsOf: BadgerIndex | undefined;
let requests: Entity[] = [];
let flags = new Map<string, Entity[]>();

/** The requests still waiting, by the entry they are about, oldest first. Worked out once each time a request changes. */
function waitingFlags(index: BadgerIndex): Map<string, Entity[]> {
  if (index === flagsOf) return flags;
  flagsOf = index;
  const now = index.byType.requests ?? NONE;
  if (now.length === requests.length && now.every((e, i) => e === requests[i])) return flags;
  requests = now;
  flags = new Map();
  for (const e of [...now].sort((a, b) => asString(a.createdAt).localeCompare(asString(b.createdAt)))) {
    if (!isWaiting(e)) continue;
    for (const id of new Set(asStrings(e.targets))) {
      const list = flags.get(id);
      if (list) list.push(e); else flags.set(id, [e]);
    }
  }
  return flags;
}

/** What was asked. A request someone wrote with a name and no summary still says something; "Look at …" does not. */
function noteOf(e: Entity | undefined): string {
  const name = asString(e?.name);
  return asString(e?.summary) || (name.startsWith('Look at ') ? '' : name);
}

export interface AgentFlagProps {
  id: string;
  size?: 'sm' | 'md';
  /** Class that hides the button until its row or panel is pointed at. Left out while the entry is flagged. */
  quiet?: string;
}

/** Marks an entry for an agent to look at, with an optional note. Filled in while a request about the entry is waiting. */
export function AgentFlag({ id, size = 'sm', quiet }: AgentFlagProps) {
  const pop = usePopover();
  const open = useBadger((s) => waitingFlags(s.index).get(id) ?? NONE);
  const first = usePlainText(noteOf(open.find(noteOf)));
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const on = open.length > 0;

  const send = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await flagEntry(id, text);
      setText('');
      pop.close();
      pop.anchor?.focus();
      toast('Flagged for an agent', { tone: 'ok', key: 'agent-flag' });
    } catch { /* the store has shown the error; the text is kept */ } finally { setBusy(false); }
  };

  return (
    <>
      <IconButton
        icon="Flag" size={size} label={on ? `Flagged for an agent${first && `: ${requestName(first)}`}` : 'Flag for an agent'} className={cx('agent-flag', on ? 'is-on' : quiet)}
        data-hue={COLLECTION_BY_KEY.requests.hue} data-count={open.length > 1 ? open.length : undefined} {...pop.trigger}
      />
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} placement="bottom-end" width="22rem" label="Flag for an agent">
        <div className="ask-pop">
          {on && <OpenFlags list={open} />}
          <TextArea autoFocus rows={3} value={text} onChange={setText} aria-label="Note for the agent" placeholder="Note for the agent (optional)" onKeyDown={onSendKey(() => { void send(); })} />
          <Button variant="primary" busy={busy} onClick={() => { void send(); }}>{on ? 'Flag again' : 'Flag'}</Button>
        </div>
      </Popover>
    </>
  );
}

function OpenFlags({ list }: { list: Entity[] }) {
  const now = useNow();
  return <ul className="ask-flags">{list.map((e) => <OpenFlag key={e.id} e={e} now={now} />)}</ul>;
}

function OpenFlag({ e, now }: { e: Entity; now: number }) {
  const note = usePlainText(noteOf(e));
  return (
    <li>
      <span className={cx('grow', !note && 'faint')}>{note || 'No note'}</span>
      <span className="meta" title={fullDate(e.createdAt)}>{timeAgo(e.createdAt, now)}</span>
      <Button size="sm" variant="ghost" onClick={() => { void patchEntity(e.id, { state: 'dismissed' }).catch(() => undefined); }}>Remove</Button>
    </li>
  );
}
