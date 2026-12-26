// Free-form links and web links.

import { useMemo } from 'react';
import type { Link, WebRef } from '../../shared/types.ts';
import { LINK_RELS } from '../../shared/schema.ts';
import type { SaveResult } from '../lib/drafts.ts';
import { useDraft, useRows } from '../lib/drafts.ts';
import { useIndex } from '../lib/store.ts';
import { asRows, asString } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { Icon } from '../ui/Icon.tsx';
import { EntityChip } from './EntityChip.tsx';
import { EntityPicker } from './EntityPicker.tsx';
import { MarkdownEditor } from './MarkdownEditor.tsx';
import { SuggestInput } from './SuggestInput.tsx';

function RelInput({ value, onChange }: { value: string; onChange: (rel: string) => SaveResult }) {
  const draft = useDraft(value, (v) => (v.trim() ? onChange(v.trim()) : undefined), 1200);
  const index = useIndex();
  // Verbs already used in this project come after the standard ones.
  const verbs = useMemo(() => {
    const used = new Set<string>(LINK_RELS);
    for (const e of index.byId.values()) for (const l of asRows(e.links)) if (asString(l.rel)) used.add(asString(l.rel));
    return [...used];
  }, [index]);
  return (
    <SuggestInput
      value={draft.value} label="Relation" placeholder="relation" suggestions={verbs} className="is-rel"
      onChange={draft.set} onBlur={draft.flush} onCommit={(v) => { draft.set(v); draft.flush(); }}
    />
  );
}

/** Typed links to other entities: "This <relation> <entity>", with a note. value is Entity.links. */
export function LinksEditor({ value, onChange, entityId }: { value: unknown; onChange: (links: Link[]) => SaveResult; entityId?: string }) {
  const list = useRows(asRows<Link>(value), onChange);
  return (
    <div className="stack gap-1">
      {list.rows.map((link, i) => {
        const key = list.keys[i];
        return (
          <div key={key} className="ent-linkrow">
            <RelInput value={asString(link.rel) || 'related to'} onChange={(rel) => list.update(list.at(key), (l) => ({ ...l, rel }))} />
            <EntityChip id={asString(link.to)} />
            <div className="ent-linknote">
              <MarkdownEditor singleLine value={link.note} placeholder="Add a note" label="Link note"
                onChange={(note) => list.update(list.at(key), (l) => { const next = { ...l, note }; if (!note.trim()) delete (next as Link).note; return next; })} />
            </div>
            <IconButton icon="X" size="sm" label="Remove link" className="ent-quiet" onClick={() => { void list.remove(i); }} />
          </div>
        );
      })}
      <EntityPicker
        to="any" value={[]} exclude={entityId ? [entityId] : undefined}
        onChange={(ids) => { if (ids[0]) void list.insert(list.rows.length, { to: ids[0], rel: 'related to' }); }}
        trigger={(p) => <Button variant="ghost" size="sm" icon="Plus" className="ent-add" {...p}>Link to…</Button>}
      />
    </div>
  );
}

const hostOf = (url: string): string => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
/** An address that is safe to put in a link, or undefined. */
export const safeHref = (url: string): string | undefined => (/^(https?|mailto):/i.test(url) ? url : /^[\w-]+(\.[\w-]+)+/.test(url) ? `https://${url}` : undefined);

/** Web links with a title and note. value is Entity.urls. */
export function UrlList({ value, onChange }: { value: unknown; onChange: (urls: WebRef[]) => SaveResult }) {
  const list = useRows(asRows<WebRef>(value), onChange);
  const setText = (key: string, field: 'title' | 'note' | 'url') => (text: string) => list.update(list.at(key), (u) => {
    const next: WebRef = { ...u, [field]: text.trim() };
    if (!text.trim() && field !== 'url') delete next[field];
    return next;
  });
  return (
    <div className="stack gap-1">
      {list.rows.map((u, i) => {
        const key = list.keys[i];
        const url = asString(u.url);
        const href = safeHref(url);
        return (
          <div key={key} className="ent-rowcard">
            <div className="grow stack gap-1">
              <div className="row gap-2">
                <div className="grow"><MarkdownEditor singleLine value={u.title} placeholder={url ? hostOf(url) : 'Title'} label="Link title" onChange={setText(key, 'title')} className="strong" /></div>
                {href && <a className="ui-btn is-ghost is-sm" href={href} target="_blank" rel="noopener noreferrer"><Icon name="ExternalLink" size="sm" /><span className="truncate">{hostOf(href)}</span></a>}
              </div>
              <div className="ent-cell"><span className="label">Address</span><MarkdownEditor singleLine value={url} placeholder="https://…" autoFocus={!url} label="Web address" onChange={setText(key, 'url')} /></div>
              <div className="ent-cell"><span className="label">Note</span><MarkdownEditor singleLine value={u.note} placeholder="Why it matters" label="Link note" onChange={setText(key, 'note')} /></div>
            </div>
            <IconButton icon="X" size="sm" label="Remove link" className="ent-quiet" onClick={() => { void list.remove(i); }} />
          </div>
        );
      })}
      <Button variant="ghost" size="sm" icon="Plus" className="ent-add" onClick={() => { void list.insert(list.rows.length, { url: '' }); }}>Add web link</Button>
    </div>
  );
}
