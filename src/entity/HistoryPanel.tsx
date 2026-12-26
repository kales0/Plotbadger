// What changed: field-by-field differences and the per-entity history with restore.

import { memo, useEffect, useMemo, useState } from 'react';
import type { Entity, HistoryEntry } from '../../shared/types.ts';
import { BASE_KEYS, COLLECTION_BY_KEY } from '../../shared/schema.ts';
import { fetchHistory, restoreHistory, useBadger } from '../lib/store.ts';
import { cx, errorText, fullDate, sameJson, timeAgo } from '../lib/util.ts';
import { Button } from '../ui/Button.tsx';
import { Spinner } from '../ui/Feedback.tsx';
import { confirm } from '../ui/Modal.tsx';
import { fieldLabel, fieldText } from './fieldText.ts';
import { AuthorBadge } from './NotesThread.tsx';

type Part = { text: string; op: 'same' | 'add' | 'del' };

/** Word-level difference (longest common subsequence). Long texts fall back to whole-block. */
function diffWords(a: string, b: string): Part[] {
  const x = a.split(/(\s+)/).filter(Boolean);
  const y = b.split(/(\s+)/).filter(Boolean);
  if (x.length * y.length > 600_000) return [{ text: a, op: 'del' }, { text: b, op: 'add' }];
  const w = y.length + 1;
  const t = new Uint32Array((x.length + 1) * w);
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) {
    t[i * w + j] = x[i] === y[j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
  }
  const out: Part[] = [];
  const push = (text: string, op: Part['op']) => {
    const last = out[out.length - 1];
    if (last?.op === op) last.text += text;
    else out.push({ text, op });
  };
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { push(x[i], 'same'); i++; j++; }
    else if (i < x.length && (j >= y.length || t[(i + 1) * w + j] >= t[i * w + j + 1])) push(x[i++], 'del');
    else push(y[j++], 'add');
  }
  return out;
}

/** Inline before/after of two texts: removed words struck through, added words highlighted. */
export const DiffText = memo(function DiffText({ before, after }: { before: string; after: string }) {
  const parts = useMemo(() => diffWords(before, after), [before, after]);
  return (
    <div className="diff">
      {parts.map((p, i) => (p.op === 'same' ? <span key={i}>{p.text}</span> : p.op === 'add'
        ? <ins key={i} data-hue="mint">{p.text}</ins> : <del key={i} data-hue="coral">{p.text}</del>))}
    </div>
  );
});

const IGNORED = new Set(['updatedAt', 'updatedBy', 'createdAt', 'createdBy', 'id', 'type']);

/** Top-level keys that differ between two versions, in schema order. */
export function changedFields(before: Entity | null | undefined, after: Entity | null | undefined): string[] {
  const type = (after ?? before)?.type;
  const order = [...BASE_KEYS, ...(type ? COLLECTION_BY_KEY[type]?.fields.map((f) => f.key) ?? [] : [])] as string[];
  const rank = (k: string) => { const i = order.indexOf(k); return i < 0 ? 999 : i; };
  return [...new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])]
    .filter((k) => !IGNORED.has(k) && !sameJson(before?.[k], after?.[k]))
    .sort((a, b) => rank(a) - rank(b));
}

/** Field-by-field differences between two versions of an entity. null = did not exist. */
export function EntityDiff({ before, after, fields }: { before: Entity | null | undefined; after: Entity | null | undefined; fields?: string[] }) {
  const type = (after ?? before)?.type;
  const find = (id: string) => useBadger.getState().entities[id];
  const keys = (fields ?? changedFields(before, after)).filter((k) => !IGNORED.has(k));
  const rows = keys
    .map((k) => ({ k, a: fieldText(type, k, before?.[k], find), b: fieldText(type, k, after?.[k], find) }))
    .filter((r) => r.a !== r.b);
  if (!rows.length) return <p className="meta">{keys.length ? 'Only layout or formatting changed.' : 'No visible differences.'}</p>;
  return (
    <dl className="diff-list">
      {rows.map((r) => (
        <div key={r.k}>
          <dt className="label">{fieldLabel(type, r.k)}</dt>
          <dd><DiffText before={r.a} after={r.b} /></dd>
        </div>
      ))}
    </dl>
  );
}

const OP_LABEL: Record<string, string> = { create: 'created this', update: 'changed', delete: 'deleted this', restore: 'restored', project: 'changed the project' };

/** Every recorded version of one entity, newest first, each with its changes and a Restore button. */
export function HistoryPanel({ id }: { id: string }) {
  const stamp = useBadger((s) => s.entities[id]?.updatedAt);
  const type = useBadger((s) => s.entities[id]?.type);
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    fetchHistory(id).then(
      (list) => { if (live) { setEntries(Array.isArray(list) ? list : []); setError(''); } },
      (e: unknown) => { if (live) setError(errorText(e)); },
    );
    return () => { live = false; };
  }, [id, stamp, round]);

  if (error) return <p className="meta">Could not load the history: {error} <Button size="sm" variant="ghost" onClick={() => setRound(round + 1)}>Try again</Button></p>;
  if (!entries) return <Spinner size="sm" />;
  if (!entries.length) return <p className="meta">No changes recorded yet.</p>;

  const restore = async (h: HistoryEntry) => {
    const created = !h.before;
    const yes = await confirm(created
      ? { title: 'Undo creating this entry?', message: 'It did not exist before this change, so it will be moved to the trash.', confirmLabel: 'Move to trash', danger: true }
      : { title: 'Go back to before this change?', message: `The entry returns to how it was before ${fullDate(h.at)}. Later changes stay in the history, so you can come back.`, confirmLabel: 'Restore' });
    if (yes) await restoreHistory(id, h.entryId).then(() => setRound((n) => n + 1), () => undefined);
  };

  return (
    <ol className="hist">
      {entries.map((h) => {
        const isOpen = open === h.entryId;
        const fields = h.fields ?? changedFields(h.before, h.after);
        return (
          <li key={h.entryId} className={cx('hist-item', isOpen && 'is-open')}>
            <button type="button" className="hist-head" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : h.entryId)}>
              <AuthorBadge by={h.by} />
              <span className="truncate grow">{OP_LABEL[h.op] ?? h.op}{h.op === 'update' && fields.length > 0 && ` ${fields.map((f) => fieldLabel(type, f)).join(', ')}`}</span>
              <span className="meta" title={fullDate(h.at)}>{timeAgo(h.at)}</span>
            </button>
            {isOpen && (
              <div className="stack gap-2 hist-body">
                <EntityDiff before={h.before} after={h.after} />
                <span><Button size="sm" icon="Undo2" onClick={() => { void restore(h); }}>{h.before ? 'Restore the version before this' : 'Undo creation'}</Button></span>
              </div>
            )}
          </li>
        );
      })}
    </ol>
  );
}
