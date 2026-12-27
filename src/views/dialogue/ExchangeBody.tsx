// One exchange as text you can read: the player's side, then the response, then what it needs and
// gives. Everything is edited where it stands. Used by the outline and by the panel beside the diagram.

import { useMemo, useState } from 'react';
import { EntityPicker, MarkdownEditor } from '../../entity/index.ts';
import { plainText } from '../../lib/markdown.ts';
import { useBadger } from '../../lib/store.ts';
import { asString, asStrings } from '../../lib/util.ts';
import { Chip, Icon, Select } from '../../ui/index.ts';
import type { TriggerProps } from '../../ui/index.ts';
import { KINDS as CHANGE_KINDS } from '../review/changed.ts';
import type { ExchangeEdits, RowChange } from './exchanges.ts';
import { GIVES_TO, kindOf, NEEDS_TO, partLabel } from './kinds.ts';
import { RefRun } from './RefChips.tsx';
import { needsLabel } from './sim.ts';
import type { Mark } from './sim.ts';
import { subtree } from './tree.ts';
import type { Exchange, Tree, Twig } from './tree.ts';

const find = (id: string) => useBadger.getState().entities[id];

/** Short name of an exchange for menus and lists. */
export function exchangeName(row: Exchange, max = 60): string {
  const text = plainText(row.prompt, find) || (asString(row.kind) === 'npc' ? plainText(row.response, find) : '') || kindOf(row.kind).label;
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** "Added" or "Changed" on one exchange, in the chip every page uses for those words. Pointing at it names the parts that differ. */
export function RowMark({ change }: { change: RowChange | undefined }) {
  if (!change) return null;
  const kind = CHANGE_KINDS.find((k) => k.value === (change.kind === 'new' ? 'created' : 'updated'));
  if (!kind) return null;
  const title = change.kind === 'new'
    ? 'This exchange was added after you last accepted this conversation.'
    : `Changed after you last accepted this conversation: ${change.parts.map(partLabel).join(', ')}.`;
  return <Chip hue={kind.hue} className="chg-chip" title={title}>{kind.label}</Chip>;
}

const save = (edits: ExchangeEdits, key: string, field: string) => (text: string) => edits.set(key, field, text.trim() ? text : undefined);

interface PartProps { twig: Twig; edits: ExchangeEdits }

export function PromptText({ twig, edits, onEnter, onDeleteEmpty }: PartProps & { onEnter?: () => void; onDeleteEmpty?: () => void }) {
  const { row } = twig;
  const kind = kindOf(row.kind);
  return (
    <div data-cell className="dlg-prompt">
      <MarkdownEditor singleLine value={row.prompt} className="strong" label={kind.prompt} placeholder={kind.prompt} onChange={save(edits, row.key, 'prompt')} onSubmit={onEnter} onDeleteEmpty={onDeleteEmpty} />
    </div>
  );
}

export function ResponseText({ twig, edits, onEnter }: PartProps & { onEnter?: () => void }) {
  return (
    <div data-cell className="dlg-response">
      <MarkdownEditor value={twig.row.response} label="Response" placeholder="How they respond" onChange={save(edits, twig.row.key, 'response')} onSubmit={onEnter} />
    </div>
  );
}

/** Needs, gives, only once and note: only what is filled in. */
export function ExchangeFacts({ twig, edits, active, mark, noting, onNoting }: PartProps & { active: boolean; mark?: Mark; noting: boolean; onNoting: (on: boolean) => void }) {
  const { row } = twig;
  const set = (field: string) => (value: unknown) => { void Promise.resolve(edits.set(row.key, field, value)).catch(() => undefined); };
  const note = asString(row.note);
  return (
    <>
      <RefRun label={needsLabel(mark)} icon="Lock" to={NEEDS_TO} value={row.requires} active={active} onChange={set('requires')} />
      <RefRun label="Gives" icon="Gift" to={GIVES_TO} value={row.gives} active={active} onChange={set('gives')} />
      {row.once === true && <div className="dlg-run"><Chip outline onRemove={active ? () => set('once')(undefined) : undefined} removeLabel="Allow it again">Only once</Chip></div>}
      {(note || noting) && (
        <div data-cell className="dlg-note">
          <Icon name="StickyNote" size="sm" />
          <MarkdownEditor key={noting && !note ? 'new' : 'note'} singleLine value={note} className="meta" label="Note" placeholder="Note" autoFocus={noting && !note}
            onChange={save(edits, row.key, 'note')} onEditingChange={(on) => { if (!on) onNoting(false); }} />
        </div>
      )}
    </>
  );
}

const pill = (label: string) => (p: TriggerProps) => (
  <button type="button" className="ui-optsel is-empty" {...p}><Icon name="Plus" size="sm" /><span>{label}</span></button>
);

/** What can still be added, and where the exchange sits. */
export function ExchangeTools({ twig, tree, edits, noting, onNoting }: PartProps & { tree: Tree; noting: boolean; onNoting: (on: boolean) => void }) {
  const { row } = twig;
  const set = (field: string) => (value: unknown) => { void Promise.resolve(edits.set(row.key, field, value)).catch(() => undefined); };
  const places = useMemo(() => {
    const own = subtree(tree, row.key);
    return tree.order.filter((t) => !own.has(t.row.key)).map((t) => ({ value: t.row.key, label: `${'\u2003'.repeat(t.depth)}${exchangeName(t.row, 48)}` }));
  }, [tree, row.key]);
  return (
    <div className="dlg-tools">
      {!asStrings(row.requires).length && <EntityPicker to={NEEDS_TO} value={[]} onChange={set('requires')} trigger={pill('Needs')} />}
      {!asStrings(row.gives).length && <EntityPicker to={GIVES_TO} value={[]} onChange={set('gives')} trigger={pill('Gives')} />}
      {row.once !== true && <button type="button" className="ui-optsel is-empty" onClick={() => set('once')(true)}><Icon name="Plus" size="sm" /><span>Only once</span></button>}
      {!asString(row.note) && !noting && <button type="button" className="ui-optsel is-empty" onClick={() => onNoting(true)}><Icon name="Plus" size="sm" /><span>Note</span></button>}
      <span className="dlg-after">
        <span className="meta">Comes after</span>
        <Select size="sm" label="Comes after" value={twig.parent ?? ''} placeholder="The start" options={places} onChange={(v) => { edits.move(row.key, v || undefined); }} />
      </span>
    </div>
  );
}

/** Whether a new, still empty note is being written. */
export const useNoting = () => useState(false);
