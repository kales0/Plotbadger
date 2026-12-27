// The conversation as an indented script: reads top to bottom, edits in place. While writing, Enter
// adds the next exchange, Tab and Shift+Tab nest it, Up and Down walk through the text.

import { memo, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent } from 'react';
import { Slide, usePlainText } from '../../entity/index.ts';
import { asString, asStrings, cx, isEmpty } from '../../lib/util.ts';
import { Button, Icon, IconButton, Menu } from '../../ui/index.ts';
import { arrowToCell, openCell, useWantedCell } from './cells.ts';
import { ExchangeFacts, ExchangeTools, PromptText, ResponseText, RowMark, useNoting } from './ExchangeBody.tsx';
import type { ExchangeEdits, RowChange } from './exchanges.ts';
import { kindOf } from './kinds.ts';
import { AddMenu, KindMark, PlusButton } from './KindMenu.tsx';
import { MARK_WORDS } from './sim.ts';
import type { Mark } from './sim.ts';
import { canFollow, siblingsOf, subtree } from './tree.ts';
import type { Spot, Tree, Twig } from './tree.ts';

type Zone = 'above' | 'inside' | 'below';

/** Where a dropped exchange ends up. "Below" an exchange that has follow-ups means first among them. */
function landing(target: Twig, zone: Zone): { parent?: string; spot?: Spot } {
  if (zone === 'above') return { parent: target.parent, spot: { before: target.row.key } };
  if (zone === 'inside') return { parent: target.row.key };
  const first = target.children[0];
  return first ? { parent: target.row.key, spot: { before: first.row.key } } : { parent: target.parent, spot: { after: target.row.key } };
}

interface RowProps {
  twig: Twig;
  tree: Tree;
  edits: ExchangeEdits;
  active: boolean;
  closed: boolean;
  flash: boolean;
  /** New or changed since the author last accepted. */
  edit?: RowChange;
  mark?: Mark;
  dragging: boolean;
  zone?: Zone;
  onSelect: (key: string) => void;
  onToggle: (key: string) => void;
  onDrag: (key: string | null) => void;
  onBack: (key: string) => void;
}

const OutlineRow = memo(function OutlineRow({ twig, tree, edits, active, closed, flash, edit, mark, dragging, zone, onSelect, onToggle, onDrag, onBack }: RowProps) {
  const { row, depth } = twig;
  const { key } = row;
  const [noting, setNoting] = useNoting();
  const reply = usePlainText(row.response);
  const level = siblingsOf(tree, twig);
  const at = level.indexOf(twig);
  const blank = isEmpty(row.prompt) && isEmpty(row.response) && isEmpty(row.requires) && isEmpty(row.gives) && !twig.children.length;
  const onDragStart = (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('application/x-badger-exchange', key);
    const line = e.currentTarget.closest('.dlg-row');
    if (line) e.dataTransfer.setDragImage(line, 12, 12);
    onDrag(key);
  };
  return (
    <div
      className={cx('dlg-row', active && 'is-active', closed && 'is-closed', dragging && 'is-dragging', mark && `is-${mark}`, zone && `is-drop-${zone}`)}
      data-row-key={key} data-cells={key} role="listitem" aria-level={depth + 1}
      onFocusCapture={() => { if (!active) onSelect(key); }}
      onClick={() => { if (!active) onSelect(key); }}
    >
      {Array.from({ length: depth }, (_, i) => <span key={i} className="dlg-guide" aria-hidden />)}
      <div className={cx('dlg-row-box', flash && 'flash')}>
        <div className="dlg-gutter">
          <button type="button" className="dlg-grip" draggable aria-label="Drag to move" onDragStart={onDragStart} onDragEnd={() => onDrag(null)}><Icon name="GripVertical" size="sm" /></button>
          <button type="button" className="dlg-fold" aria-expanded={!closed} aria-label={closed ? 'Expand' : 'Collapse'} onClick={(e) => { e.stopPropagation(); onToggle(key); }}><Icon name="ChevronRight" size="sm" /></button>
          <KindMark kind={row.kind} onChange={(kind) => { void Promise.resolve(edits.set(key, 'kind', kind)).catch(() => undefined); }}>{kindOf(row.kind).label}</KindMark>
        </div>
        <div className="dlg-row-text">
          {/* The mark for a change stands directly after the first line of the row. */}
          <div className="dlg-row-first">
            <PromptText twig={twig} edits={edits} onEnter={() => edits.addBelow(key)} onDeleteEmpty={blank ? () => onBack(key) : undefined} />
            <RowMark change={edit} />
          </div>
          {closed && (
            <button type="button" className="dlg-brief meta" onClick={() => onToggle(key)}>
              <span className="truncate">{reply}</span>
              {asStrings(row.requires).length > 0 && <span className="dlg-brief-word"><Icon name="Lock" size="sm" />Locked</span>}
              {asStrings(row.gives).length > 0 && <span className="dlg-brief-word"><Icon name="Gift" size="sm" />Gives</span>}
            </button>
          )}
          <Slide open={!closed}>
            <ResponseText twig={twig} edits={edits} onEnter={() => edits.addBelow(key)} />
            <ExchangeFacts twig={twig} edits={edits} active={active} mark={mark} noting={noting} onNoting={setNoting} />
          </Slide>
          <Slide open={active && !closed}>
            <ExchangeTools twig={twig} tree={tree} edits={edits} noting={noting} onNoting={setNoting} />
          </Slide>
        </div>
        <div className="dlg-row-end">
          {mark && <span className="dlg-state">{MARK_WORDS[mark]}</span>}
          <PlusButton label="Add a follow-up" onPick={(kind) => edits.add(key, kind)} />
          <Menu
            label="Exchange" placement="bottom-end" width="15rem"
            items={[
              { label: 'Add below', icon: 'Plus', hint: 'Enter', onSelect: () => edits.addBelow(key) },
              'divider',
              { label: 'Move in', icon: 'ArrowRight', hint: 'Tab', disabled: at < 1, onSelect: () => edits.indent(key) },
              { label: 'Move out', icon: 'ArrowLeft', hint: 'Shift Tab', disabled: !twig.parent, onSelect: () => edits.outdent(key) },
              { label: 'Move up', icon: 'ArrowUp', hint: 'Alt ↑', disabled: at < 1, onSelect: () => edits.shift(key, -1) },
              { label: 'Move down', icon: 'ArrowDown', hint: 'Alt ↓', disabled: at >= level.length - 1, onSelect: () => edits.shift(key, 1) },
              'divider',
              { label: 'Delete', icon: 'Trash2', danger: true, onSelect: () => { void edits.remove(key); } },
            ]}
            trigger={(p) => <IconButton icon="Ellipsis" size="sm" label="More" {...p} />}
          />
        </div>
      </div>
    </div>
  );
});

export function Outline({ tree, edits, selected, onSelect, closed, onToggle, marks, changed, edited, want, onWanted }: {
  tree: Tree; edits: ExchangeEdits; selected: string | null; onSelect: (key: string) => void;
  closed: ReadonlySet<string>; onToggle: (key: string) => void; marks?: Map<string, Mark>; changed: ReadonlySet<string>; edited: ReadonlyMap<string, RowChange>;
  want: string | null; onWanted: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<{ key: string; zone: Zone } | null>(null);
  useWantedCell(box, want, onWanted);

  const endDrag = useRef((key: string | null) => { setDrag(key); if (!key) setOver(null); }).current;
  // The row that takes the caret after an empty one is deleted with Backspace.
  const back = (key: string) => {
    const before = box.current?.querySelector(`[data-cells="${CSS.escape(key)}"]`)?.previousElementSibling;
    void edits.remove(key, true);
    openCell(before?.querySelector('[data-cell]'));
  };
  const backRef = useRef(back);
  backRef.current = back;
  const onBack = useRef((key: string) => backRef.current(key)).current;

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const t = e.target;
    if (e.defaultPrevented || !(t instanceof HTMLTextAreaElement)) return;
    const key = t.closest('[data-cells]')?.getAttribute('data-cells');
    if (!key) return;
    if (e.key === 'Tab' && !e.altKey && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      if (e.shiftKey) edits.outdent(key); else edits.indent(key);
    } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      edits.shift(key, e.key === 'ArrowUp' ? -1 : 1);
    } else arrowToCell(e, box.current);
  };

  const target = (e: DragEvent): { key: string; zone: Zone } | null => {
    const line = e.target instanceof Element ? e.target.closest('.dlg-row') : null;
    const key = line?.getAttribute('data-row-key');
    if (!drag || !line || !key || key === drag) return null;
    const r = line.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    const zone: Zone = y < 0.3 ? 'above' : y > 0.7 ? 'below' : 'inside';
    const twig = tree.byKey.get(key);
    return twig && canFollow(tree, drag, landing(twig, zone).parent) && !subtree(tree, drag).has(key) ? { key, zone } : null;
  };
  const onDragOver = (e: DragEvent) => {
    if (!drag) return;
    const next = target(e);
    if (next) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; }
    if (next?.key !== over?.key || next?.zone !== over?.zone) setOver(next);
  };
  const onDrop = (e: DragEvent) => {
    const next = target(e);
    if (!drag || !next) return;
    e.preventDefault();
    const to = landing(tree.byKey.get(next.key) as Twig, next.zone);
    edits.move(drag, to.parent, to.spot);
    setDrag(null);
    setOver(null);
  };

  return (
    <div className="dlg-outline" ref={box} onKeyDown={onKeyDown} onDragOver={onDragOver} onDrop={onDrop}>
      <div role="list">
        {tree.order.map((t) => (
          <OutlineRow
            key={t.row.key} twig={t} tree={tree} edits={edits} active={selected === t.row.key} closed={closed.has(t.row.key)} flash={changed.has(t.row.key)} edit={edited.get(t.row.key)}
            mark={marks?.get(t.row.key)} dragging={drag === t.row.key} zone={over?.key === t.row.key ? over.zone : undefined}
            onSelect={onSelect} onToggle={onToggle} onDrag={endDrag} onBack={onBack}
          />
        ))}
      </div>
      <AddMenu onPick={(kind) => edits.add(undefined, kind)} trigger={(p) => <Button variant="ghost" size="sm" icon="Plus" className="dlg-add" {...p}>New exchange</Button>} />
    </div>
  );
}

/** Keys worth collapsing: everything that has more than the player's side. */
export const collapsible = (tree: Tree): string[] => tree.order.filter((t) => asString(t.row.response) || !isEmpty(t.row.requires) || !isEmpty(t.row.gives)).map((t) => t.row.key);
