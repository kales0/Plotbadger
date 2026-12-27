// What the author has asked agents to do, and what they answered.

import { memo, useDeferredValue, useMemo, useState } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { EntityActions, EntityChip, EntitySheet, Markdown, MarkdownEditor, RefsField, ReviewDot, Slide, useFlash, usePlainText } from '../../entity/index.ts';
import { useNow } from '../../lib/hooks.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useCollection } from '../../lib/store.ts';
import { asString, asStrings, cx, fullDate, isEmpty, timeAgo } from '../../lib/util.ts';
import { Button, Chip, EmptyState, Icon, IconButton, SearchInput, Section, Select, TextArea, Toggle } from '../../ui/index.ts';
import { AGENT_SENTENCE, copyAgentSentence, createRequest, onSendKey, requestState, requestText } from './AskAgent.tsx';
import type { RequestState as State } from './AskAgent.tsx';

const quietly = (p: Promise<unknown>) => { void p.catch(() => undefined); };
const setState = (id: string, state: State) => quietly(patchEntity(id, { state }));

function Composer({ onSent }: { onSent: () => void }) {
  const [draft, setDraft] = usePref<{ text?: string; targets?: string[] }>('review.ask', {});
  const [busy, setBusy] = useState(false);
  const text = asString(draft.text);
  const targets = asStrings(draft.targets);
  const send = async () => {
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await createRequest(text, targets);
      setDraft({});
      onSent();
    } catch { /* the store has shown the error; the text is kept */ } finally { setBusy(false); }
  };
  return (
    <div className="rq-new">
      <TextArea bare rows={2} value={text} onChange={(v) => setDraft({ text: v, targets })} aria-label="New request" placeholder="Ask an agent to…" onKeyDown={onSendKey(() => { void send(); })} />
      <div className="row wrap gap-2">
        <span className="meta">About</span>
        <RefsField value={targets} onChange={(ids) => setDraft({ text, targets: ids })} placeholder="Choose entries" />
        <span className="spacer" />
        <Button variant="primary" icon="Send" busy={busy} disabled={!text.trim()} onClick={() => { void send(); }}>Add request</Button>
      </div>
    </div>
  );
}

/** Written out above the rest of the request. */
const IN_ROW = ['name', 'summary', 'body', 'targets', 'response', 'state', 'story'];

const Request = memo(function Request({ e, state, open, age, onToggle }: { e: Entity; state: State; open: boolean; age: string; onToggle: (id: string) => void }) {
  const flash = useFlash(e.id);
  const ask = usePlainText(e.summary) || asString(e.name) || e.id;
  const answer = usePlainText(e.response);
  const targets = asStrings(e.targets);
  const save = (key: string) => (v: string) => patchEntity(e.id, { [key]: v.trim() ? v : null });
  const saveAsk = (v: string) => {
    if (!v.trim()) return undefined;
    // The name was made from the ask, so it follows it until someone gives the request its own name. A short ask
    // is its name alone, with no summary.
    const follows = requestText(asString(e.summary) || asString(e.name)).name === asString(e.name);
    if (!follows) return patchEntity(e.id, { summary: v });
    const { name, summary } = requestText(v);
    return patchEntity(e.id, { name, summary: summary ?? null });
  };
  const waiting = state === 'open' || state === 'in-progress';
  return (
    <li className={cx('rq', flash && 'flash', open && 'is-open')}>
      <div className="rq-top">
        <button type="button" className="rq-main" aria-expanded={open} onClick={() => onToggle(e.id)}>
          <Icon name="ChevronRight" size="sm" className={cx('rv-chevron', open && 'is-open')} />
          <span className={cx('grow', open ? 'faint clamp-1' : 'rq-ask clamp-3')}>{ask}</span>
          <ReviewDot id={e.id} />
          {!open && !isEmpty(e.response) && <Chip hue="mint" icon="MessageSquare">Answered</Chip>}
          <span className="meta rv-row-age" title={fullDate(waiting ? e.createdAt : e.updatedAt)}>{age}</span>
        </button>
        <EntityActions id={e.id} className="ent-quiet is-over is-top" />
        <IconButton size="sm" icon={waiting ? 'Check' : 'RotateCcw'} label={waiting ? 'Mark done' : 'Reopen'} onClick={() => setState(e.id, waiting ? 'done' : 'open')} />
      </div>
      {!open && (targets.length > 0 || answer) && (
        <div className="rq-under">
          {targets.length > 0 && <div className="row wrap gap-1">{targets.map((id, i) => <EntityChip key={`${id}${i}`} id={id} />)}</div>}
          {answer && <p className="muted clamp-2">{answer}</p>}
        </div>
      )}
      <Slide open={open}>
        <div className="rq-body">
          <MarkdownEditor value={e.summary ?? e.name} onChange={saveAsk} label="The ask" placeholder="The ask" className="rq-ask" />
          <MarkdownEditor value={e.body} onChange={save('body')} label="Details" placeholder="Add details" />
          <div className="row wrap gap-2">
            <span className="meta">About</span>
            <RefsField value={targets} exclude={[e.id]} onChange={(ids) => quietly(patchEntity(e.id, { targets: ids.length ? ids : null }))} placeholder="Choose entries" />
          </div>
          {!isEmpty(e.response) && <div className="rq-answer" data-hue="mint"><span className="label">Answer</span><Markdown text={e.response} /></div>}
          <EntitySheet id={e.id} omit={IN_ROW} dense />
          <div className="row wrap gap-2">
            {waiting && <Button size="sm" icon="Check" onClick={() => setState(e.id, 'done')}>Mark done</Button>}
            {!waiting && <Button size="sm" icon="RotateCcw" onClick={() => setState(e.id, 'open')}>Reopen</Button>}
            {state !== 'dismissed' && <Button size="sm" variant="ghost" icon="X" onClick={() => setState(e.id, 'dismissed')}>Dismiss</Button>}
            <Button size="sm" variant="ghost" icon="Maximize2" onClick={() => openEntity(e.id)}>Open full view</Button>
          </div>
        </div>
      </Slide>
    </li>
  );
});

type Sort = 'new' | 'old';

export function RequestsTab() {
  const all = useCollection('requests', { allBranches: true });
  const now = useNow();
  const [sort, setSort] = usePref<Sort>('review.requests.sort', 'new');
  const [showDismissed, setShowDismissed] = usePref('review.requests.dismissed', false);
  const [search, setSearch] = useState('');
  const query = useDeferredValue(search).trim().toLowerCase();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [sent, setSent] = useState(false);
  const [toggle] = useState(() => (id: string) => setOpen((s) => { const next = new Set(s); if (!next.delete(id)) next.add(id); return next; }));

  const lists = useMemo(() => {
    const out: Record<State, Entity[]> = { open: [], 'in-progress': [], done: [], dismissed: [] };
    for (const e of all) {
      if (query && ![e.name, e.summary, e.body, e.response].some((t) => asString(t).toLowerCase().includes(query))) continue;
      out[requestState(e)].push(e);
    }
    const by = (key: 'createdAt' | 'updatedAt') => (a: Entity, b: Entity) => {
      const d = asString(b[key]).localeCompare(asString(a[key]));
      return sort === 'new' ? d : -d;
    };
    out.open.sort(by('createdAt'));
    out['in-progress'].sort(by('createdAt'));
    out.done.sort(by('updatedAt'));
    out.dismissed.sort(by('updatedAt'));
    return out;
  }, [all, query, sort]);

  const dismissed = all.filter((e) => requestState(e) === 'dismissed').length;
  const list = (state: State) => (
    <ul className="rv-list">
      {lists[state].map((e) => <Request key={e.id} e={e} state={state} open={open.has(e.id)} onToggle={toggle} age={timeAgo(state === 'open' || state === 'in-progress' ? e.createdAt : e.updatedAt, now)} />)}
    </ul>
  );
  const none = lists.open.length + lists['in-progress'].length + lists.done.length + (showDismissed ? lists.dismissed.length : 0) === 0;

  return (
    <div className="view-body rv-body">
      <div className="rv-page">
        <Composer onSent={() => setSent(true)} />
        {sent && (
          <div className="rq-hint" role="status">
            <span className="grow">Paste this to your agent: <span className="strong">{AGENT_SENTENCE}</span></span>
            <Button size="sm" icon="Copy" onClick={() => { void copyAgentSentence(); }}>Copy</Button>
            <IconButton size="sm" icon="X" label="Hide" onClick={() => setSent(false)} />
          </div>
        )}
        {all.length === 0 ? <EmptyState icon="MessageSquarePlus" hue="teal" title="No requests yet" /> : (
          <>
            <div className="ui-toolbar rq-tools">
              {all.length > 3 && <SearchInput value={search} onChange={setSearch} placeholder="Search requests" />}
              {all.length > 1 && <Select size="sm" label="Sort by" value={sort} onChange={(v) => setSort(v as Sort)} options={[{ value: 'new', label: 'Newest first' }, { value: 'old', label: 'Oldest first' }]} />}
              <span className="spacer" />
              {dismissed > 0 && <Toggle checked={showDismissed} onChange={setShowDismissed} label={`Show dismissed (${dismissed})`} />}
            </div>
            {none && <EmptyState compact icon="Search" title={query ? 'Nothing matches' : 'No open requests'} actions={query ? <Button onClick={() => setSearch('')}>Clear search</Button> : undefined} />}
            {lists.open.length > 0 && (
              <Section title="Open" count={lists.open.length} hue="butter" collapsible prefKey="review.requests.open"
                actions={<Button size="sm" variant="ghost" icon="Copy" tip={AGENT_SENTENCE} onClick={() => { void copyAgentSentence(); }}>Copy message for your agent</Button>}>{list('open')}</Section>
            )}
            {lists['in-progress'].length > 0 && <Section title="In progress" count={lists['in-progress'].length} hue="sky" collapsible prefKey="review.requests.progress">{list('in-progress')}</Section>}
            {lists.done.length > 0 && <Section title="Done" count={lists.done.length} hue="mint" collapsible defaultOpen={false} prefKey="review.requests.done">{list('done')}</Section>}
            {showDismissed && lists.dismissed.length > 0 && <Section title="Dismissed" count={lists.dismissed.length}>{list('dismissed')}</Section>}
          </>
        )}
      </div>
    </div>
  );
}
