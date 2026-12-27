// The lines of a script, written like a page. Enter adds the next line, Tab changes what kind of line
// it is, Backspace in an empty line removes it.

import { useCallback, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { CollectionKey } from '../../../shared/types.ts';
import { EntityPicker, MarkdownEditor } from '../../entity/index.ts';
import { useRows } from '../../lib/drafts.ts';
import type { SaveResult } from '../../lib/drafts.ts';
import { useReorder } from '../../lib/reorder.ts';
import { showEntry } from '../../lib/home.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asRows, asString, cx } from '../../lib/util.ts';
import { Button, Chip, Icon, IconButton, Menu, toast } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';
import { arrowToCell, useWantedCell } from '../dialogue/cells.ts';
import { LINE_KINDS, lineKind, nextKind } from './lines.ts';

type Line = Record<string, unknown>;
const CHARACTERS: CollectionKey[] = ['characters'];
const quietly = (saving: SaveResult) => { void Promise.resolve(saving).catch(() => undefined); };

function Speaker({ id, onChange }: { id: string; onChange: (id: string) => void }) {
  const character = useEntity(id || undefined);
  return (
    <EntityPicker to={CHARACTERS} value={id ? [id] : []} onChange={(ids) => onChange(ids[0])} trigger={(p) => (
      <button type="button" className={cx('scr-speaker', !id && 'is-empty')} {...p}>{id ? asString(character?.name) || id : 'Who speaks?'}</button>
    )} />
  );
}

export function ScriptPage({ id, lines }: { id: string; lines: unknown }) {
  const rows = useMemo(() => asRows<Line>(lines), [lines]);
  const list = useRows(rows, (next) => patchEntity(id, { lines: next.length ? next : null }));
  const drag = useReorder((from, to) => quietly(list.move(from, to)), rows.length);
  const box = useRef<HTMLDivElement>(null);
  const [want, setWant] = useState<string | null>(null);
  const [noting, setNoting] = useState<string | null>(null);
  useWantedCell(box, want, useCallback(() => setWant(null), []));

  const addAt = (i: number, kind: string, speaker = '') => {
    quietly(list.insert(i, { kind, ...(speaker ? { speaker } : {}) }));
    setWant(list.keys[i]);
  };
  const setCell = (key: string, field: string, value: string): SaveResult => list.update(list.at(key), (row) => {
    const next = { ...row };
    if (value.trim()) next[field] = value;
    else delete next[field];
    return next;
  });
  const removeEmpty = (i: number) => {
    const neighbour = list.keys[i - 1] ?? list.keys[i + 1] ?? null;
    quietly(list.remove(i));
    setWant(neighbour);
  };
  const removeLine = (i: number) => {
    const row = rows[i];
    quietly(list.remove(i));
    if (asString(row.text).trim()) toast('Line deleted', { icon: 'Trash2', duration: 8000, action: { label: 'Undo', run: () => quietly(list.insert(i, row)) } });
  };

  return (
    <div className="scr-page" ref={box}>
      {rows.map((row, i) => {
        const key = list.keys[i];
        const kind = lineKind(row.kind);
        const speaker = asString(row.speaker);
        const note = asString(row.note);
        const onKeyDown = (e: KeyboardEvent<HTMLElement>) => {
          if (e.defaultPrevented || !(e.target instanceof HTMLTextAreaElement)) return;
          const plain = !e.ctrlKey && !e.metaKey && !e.altKey;
          if (e.key === 'Enter' && plain && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            addAt(i + 1, kind.value, kind.value === 'dialogue' ? speaker : '');
          } else if (e.key === 'Tab' && plain) {
            e.preventDefault();
            quietly(setCell(key, 'kind', nextKind(row.kind, e.shiftKey ? -1 : 1)));
          } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
            e.preventDefault();
            quietly(list.move(i, i + (e.key === 'ArrowUp' ? -1 : 1)));
          } else arrowToCell(e, box.current);
        };
        const items: MenuItem[] = [
          { label: 'Add line above', icon: 'Plus', onSelect: () => addAt(i, kind.value) },
          { label: 'Add line below', icon: 'Plus', hint: 'Enter', onSelect: () => addAt(i + 1, kind.value) },
          ...(note ? [] : [{ label: 'Add note', icon: 'StickyNote', onSelect: () => setNoting(key) }]),
          ...(speaker ? [
            { label: 'Show character on its page', icon: 'UserRound', onSelect: () => showEntry(speaker) },
            { label: 'Remove speaker', icon: 'X', onSelect: () => quietly(setCell(key, 'speaker', '')) },
          ] : []),
          'divider',
          { label: 'Move up', icon: 'ArrowUp', hint: 'Alt ↑', disabled: i === 0, onSelect: () => quietly(list.move(i, i - 1)) },
          { label: 'Move down', icon: 'ArrowDown', hint: 'Alt ↓', disabled: i === rows.length - 1, onSelect: () => quietly(list.move(i, i + 1)) },
          'divider',
          { label: 'Delete line', icon: 'Trash2', danger: true, onSelect: () => removeLine(i) },
        ];
        return (
          <div key={key} className={cx('scr-line', `is-${kind.value}`)} data-cells={key} {...drag.row(i)}>
            <button type="button" className="ent-grip scr-grip" {...drag.handle(i)}><Icon name="GripVertical" size="sm" /></button>
            <div className="scr-kind">
              <Menu label="Kind of line"
                items={LINE_KINDS.map((k, n) => ({ label: <Chip hue={k.hue}>{k.label}</Chip>, hint: n === 0 ? 'Tab' : undefined, checked: k.value === kind.value, onSelect: () => quietly(setCell(key, 'kind', k.value)) }))}
                trigger={(p) => <button type="button" className="scr-kind-chip" data-hue={kind.hue} aria-label={`${kind.label}. Change kind`} {...p}>{kind.label}</button>} />
            </div>
            <div className="scr-body">
              {(kind.value === 'dialogue' || (kind.value === 'commentary' && speaker)) && <Speaker id={speaker} onChange={(v) => quietly(setCell(key, 'speaker', v))} />}
              <div data-cell className="scr-text" onKeyDown={onKeyDown}>
                {kind.value === 'choice' && <Icon name="CornerDownRight" size="sm" className="scr-choice-mark" />}
                <MarkdownEditor key="text" value={row.text} label={kind.label} placeholder={kind.placeholder} onChange={(v) => setCell(key, 'text', v)} onDeleteEmpty={() => removeEmpty(i)} />
              </div>
            </div>
            <div className="scr-note">
              {(note || noting === key) ? (
                <MarkdownEditor key={note ? 'note' : 'new'} singleLine value={note} className="meta" label="Note" placeholder="Note" autoFocus={!note}
                  onChange={(v) => setCell(key, 'note', v)} onEditingChange={(on) => { if (!on) setNoting(null); }} />
              ) : <button type="button" className="scr-add-note meta" onClick={() => setNoting(key)}><Icon name="Plus" size="sm" />Note</button>}
            </div>
            <Menu label="Line" placement="bottom-end" width="14rem" items={items} trigger={(p) => <IconButton icon="Ellipsis" size="sm" label="More" className="scr-quiet" {...p} />} />
          </div>
        );
      })}
      <div className="scr-add" role="group" aria-label="Add a line">
        {LINE_KINDS.map((k) => <Button key={k.value} size="sm" hue={k.hue} icon="Plus" onClick={() => addAt(rows.length, k.value)}>{k.label}</Button>)}
      </div>
    </div>
  );
}
