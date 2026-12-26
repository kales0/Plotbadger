// Discussion on an entity. Agents leave suggestions and questions here instead of overwriting text.

import { useState } from 'react';
import type { Hue, Note } from '../../shared/types.ts';
import type { SaveResult } from '../lib/drafts.ts';
import { actorLabel, asRows, asString, cx, fullDate, isAgent, timeAgo } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Chip } from '../ui/Chip.tsx';
import { Icon } from '../ui/Icon.tsx';
import { SegmentedControl } from '../ui/Inputs.tsx';
import { Markdown } from './Markdown.tsx';
import { MentionTextArea } from './MentionTextArea.tsx';

type Kind = Note['kind'];
const KINDS: { value: Kind; label: string; hue: Hue; icon: string }[] = [
  { value: 'comment', label: 'Comment', hue: 'slate', icon: 'MessageSquare' },
  { value: 'suggestion', label: 'Suggestion', hue: 'mint', icon: 'Lightbulb' },
  { value: 'question', label: 'Question', hue: 'lilac', icon: 'CircleHelp' },
];

/** Who did it, with an icon that separates people from agents. */
export function AuthorBadge({ by }: { by: string | undefined }) {
  const agent = isAgent(by);
  return <span className="ent-author" data-hue={agent ? 'teal' : 'lavender'}><Icon name={agent ? 'Bot' : 'UserRound'} size="sm" />{actorLabel(by)}</span>;
}

/** Notes with author, kind and resolve; new ones are added as the user. value is Entity.notes. `resolved`: begin with the resolved ones on show. */
export function NotesThread({ value, onChange, resolved: withResolved = false }: { value: unknown; onChange: (notes: Note[]) => SaveResult; resolved?: boolean }) {
  const notes = asRows<Note>(value);
  const [text, setText] = useState('');
  const [kind, setKind] = useState<Kind>('comment');
  const [showResolved, setShowResolved] = useState(withResolved);
  const resolved = notes.filter((n) => n.resolved).length;

  const add = () => {
    if (!text.trim()) return;
    const id = `n-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
    const kept = text.trim();
    setText('');
    Promise.resolve(onChange([...notes, { id, author: 'user', at: new Date().toISOString(), kind, text: kept }])).catch(() => setText(kept));
  };
  const update = (target: Note, next: Note | null) => onChange(notes.flatMap((n) => (n === target ? (next ? [next] : []) : [n])));

  return (
    <div className="stack gap-2">
      {notes.filter((n) => showResolved || !n.resolved).map((n, i) => {
        const k = KINDS.find((x) => x.value === n.kind) ?? KINDS[0];
        return (
          <article key={asString(n.id) || i} className={cx('note', n.resolved && 'is-resolved')} data-hue={k.hue}>
            <header className="row gap-2">
              <AuthorBadge by={asString(n.author)} />
              <Chip hue={k.hue}>{k.label}</Chip>
              <span className="meta" title={fullDate(asString(n.at))}>{timeAgo(asString(n.at))}</span>
              <span className="spacer" />
              <Button size="sm" variant="ghost" icon={n.resolved ? 'RotateCcw' : 'Check'} onClick={() => { void update(n, { ...n, resolved: !n.resolved }); }}>{n.resolved ? 'Reopen' : 'Resolve'}</Button>
              <IconButton size="sm" variant="danger" icon="Trash2" label="Delete note" className="ent-quiet" onClick={() => { void update(n, null); }} />
            </header>
            <Markdown text={n.text} />
          </article>
        );
      })}
      {resolved > 0 && <Button variant="ghost" size="sm" className="ent-add note-older" onClick={() => setShowResolved(!showResolved)}>{showResolved ? 'Hide resolved' : `Show ${resolved} resolved`}</Button>}
      <div className="note-new">
        <MentionTextArea value={text} onChange={setText} rows={2} label="New note" placeholder="Leave a note for yourself or for an agent…" onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); add(); } }} />
        {text.trim() && (
          <div className="row wrap">
            <SegmentedControl label="Kind of note" value={kind} onChange={setKind} options={KINDS} />
            <span className="spacer" />
            <Button variant="primary" onClick={add} tip="Ctrl+Enter">Add note</Button>
          </div>
        )}
      </div>
    </div>
  );
}
