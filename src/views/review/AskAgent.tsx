// Leaving a request for an agent. Self-contained: the entity editor can host the button too.

import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { createEntity } from '../../lib/store.ts';
import { toast } from '../../lib/toast.ts';
import { copyText } from '../../lib/util.ts';
import { Button, Popover, TextArea, usePopover } from '../../ui/index.ts';
import './AskAgent.css';

/** What to tell an agent so that it picks the requests up. */
export const AGENT_SENTENCE = 'Check my open requests in Plotbadger (run ./badger requests) and do them.';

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

/** Small button that leaves a request about one entry. Keyed, so a half-written ask never moves to another entry. */
export function AskAgent({ targetId }: { targetId: string }) {
  return <Ask key={targetId} targetId={targetId} />;
}

function Ask({ targetId }: { targetId: string }) {
  const pop = usePopover();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await createRequest(text, [targetId]);
      setText('');
      pop.close();
      pop.anchor?.focus();
      toast('Request added. Paste this to your agent:', {
        tone: 'ok', detail: AGENT_SENTENCE, duration: 12_000, key: 'ask-agent', action: { label: 'Copy', run: () => { void copyAgentSentence(); } },
      });
    } catch { /* the store has shown the error; the text is kept */ } finally { setBusy(false); }
  };

  return (
    <>
      <Button size="sm" variant="ghost" icon="MessageSquarePlus" {...pop.trigger}>Ask an agent</Button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} placement="bottom-end" width="22rem" label="Ask an agent about this entry">
        <div className="ask-pop">
          <TextArea autoFocus rows={3} value={text} onChange={setText} aria-label="Request" placeholder="Ask an agent to…" onKeyDown={onSendKey(() => { void send(); })} />
          <Button variant="primary" icon="Send" busy={busy} disabled={!text.trim()} onClick={() => { void send(); }}>Send</Button>
        </div>
      </Popover>
    </>
  );
}
