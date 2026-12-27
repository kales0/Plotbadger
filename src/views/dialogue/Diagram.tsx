// The conversation as a tree of cards, left to right. "+" on a card adds a follow-up; dropping a card
// on another makes it follow that one. Positions are always computed, never stored.

import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, SyntheticEvent } from 'react';
import { Handle, Position, useReactFlow, useStoreApi } from '@xyflow/react';
import type { Node, NodeChange, NodeProps, NodeTypes, OnNodeDrag } from '@xyflow/react';
import { BadgerCanvas, toPx, useRemPx } from '../../canvas/index.ts';
import type { BadgerEdgeType } from '../../canvas/index.ts';
import { coverOf, EntityArt, EntityChip, usePlainText } from '../../entity/index.ts';
import { openEntity } from '../../lib/router.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Icon, IconTile, toast } from '../../ui/index.ts';
import { RowMark } from './ExchangeBody.tsx';
import type { ExchangeEdits, RowChange } from './exchanges.ts';
import { kindOf } from './kinds.ts';
import { PlusButton } from './KindMenu.tsx';
import { MARK_WORDS, needsLabel } from './sim.ts';
import type { Mark } from './sim.ts';
import { canFollow, layoutTree } from './tree.ts';
import type { Exchange, Tree } from './tree.ts';

const START = '#start';
/** Rem. Widths match the CSS; heights are only used until the cards have been measured. */
const CARD = { width: 17, height: 7 };
const START_CARD = { width: 15, height: 7 };
const GAP = { rank: 4.5, row: 1.25 };

type Add = (parent: string | undefined, kind: string) => void;
interface ExchangeData extends Record<string, unknown> { row: Exchange; mark?: Mark; flash: boolean; edit?: RowChange; add: Add }
interface StartData extends Record<string, unknown> { character: string; empty: boolean; add: Add }
type ExchangeNodeType = Node<ExchangeData, 'exchange'>;
type StartNodeType = Node<StartData, 'start'>;
type AnyNode = ExchangeNodeType | StartNodeType;

/** Controls inside a card must not select, drag or open the card. Escape still has to reach the window. */
const own = {
  onClick: (e: SyntheticEvent) => e.stopPropagation(),
  onKeyDown: (e: KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); },
};

function Chips({ label, icon, ids, outline }: { label: string; icon: string; ids: string[]; outline?: boolean }) {
  if (!ids.length) return null;
  return (
    <div className="dlg-run">
      <span className="dlg-run-label"><Icon name={icon} size="sm" />{label}</span>
      <span className="dlg-run nodrag nopan" {...own}>
        {ids.map((id) => <EntityChip key={id} id={id} outline={outline} />)}
      </span>
    </div>
  );
}

const ExchangeNode = memo(function ExchangeNode({ data, selected }: NodeProps<ExchangeNodeType>) {
  const { row, mark, flash, edit, add } = data;
  const kind = kindOf(row.kind);
  const prompt = usePlainText(row.prompt);
  const response = usePlainText(row.response);
  const note = usePlainText(row.note);
  const needs = [...new Set(asStrings(row.requires))];
  const gives = [...new Set(asStrings(row.gives))];
  return (
    <div className={cx('cv-node dlg-card', selected && 'is-selected', flash && 'flash', mark && `is-${mark}`)} data-hue={kind.hue}>
      <Handle type="target" position={Position.Left} className="cv-handle" isConnectable={false} />
      <div className="dlg-card-head">
        <Icon name={kind.icon} size="sm" /><span>{kind.label}</span>
        <span className="spacer" />
        <RowMark change={edit} />
        {mark && <span className="dlg-state">{MARK_WORDS[mark]}</span>}
      </div>
      {(prompt || kind.value !== 'npc') && <div className={cx('dlg-card-prompt clamp-3', !prompt && 'is-empty')}>{prompt || kind.prompt}</div>}
      {response
        ? <div className={cx('clamp-4', prompt || kind.value !== 'npc' ? 'dlg-card-response' : 'dlg-card-prompt')}>{response}</div>
        : <div className="dlg-card-response is-empty">No response yet</div>}
      {note && <div className="dlg-note dlg-card-note"><Icon name="StickyNote" size="sm" /><span className="clamp-2">{note}</span></div>}
      <Chips label={needsLabel(mark)} icon="Lock" ids={needs} outline />
      <Chips label="Gives" icon="Gift" ids={gives} />
      {row.once === true && <div className="meta">Only once</div>}
      <Handle type="source" position={Position.Right} className="cv-handle" isConnectable={false} />
      <span className="nodrag nopan" {...own}><PlusButton className="is-edge" label="Add a follow-up" onPick={(k) => add(row.key, k)} /></span>
    </div>
  );
});

const StartNode = memo(function StartNode({ data }: NodeProps<StartNodeType>) {
  const character = useEntity(data.character || undefined);
  return (
    <div className="cv-node dlg-start" data-hue="peach">
      {/* A picture opens large when clicked, so that click must not open the character as well. */}
      {character
        ? <span className="dlg-face" {...(coverOf(character) ? own : {})}><EntityArt id={character.id} shape="tall" fixed /></span>
        : <IconTile icon="UserRound" hue="peach" size="lg" />}
      <span className={cx('cv-node-name', !character && 'faint')}>{character ? asString(character.name) || character.id : 'No one chosen'}</span>
      <Handle type="source" position={Position.Right} className="cv-handle" isConnectable={false} />
      {/* With no exchange yet this is the one way to begin, so it stays in view. */}
      <span className="nodrag nopan" {...own}><PlusButton className={cx('is-edge', data.empty && 'is-first')} label="Add an exchange" onPick={(k) => data.add(undefined, k)} /></span>
    </div>
  );
});

const ARIA = { 'node.a11yDescription.default': 'Press Enter to edit this exchange.' };
const NODE_TYPES: NodeTypes = { exchange: ExchangeNode, start: StartNode };

/** Pans just far enough to show the selected card, e.g. when it was just added or the panel covers it. */
function KeepInView({ id }: { id: string | null }) {
  const flow = useReactFlow();
  const store = useStoreApi();
  useEffect(() => {
    if (!id) return;
    const timer = setTimeout(() => {
      const pane = store.getState().domNode;
      const card = pane?.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
      if (!pane || !card) return;
      const p = pane.getBoundingClientRect();
      const c = card.getBoundingClientRect();
      const pad = 28;
      const off = (lo: number, hi: number, min: number, max: number) => (hi - lo > max - min || lo < min ? min - lo : hi > max ? max - hi : 0);
      const dx = off(c.left, c.right, p.left + pad, p.right - pad);
      const dy = off(c.top, c.bottom, p.top + pad, p.bottom - pad);
      if (!dx && !dy) return;
      const v = flow.getViewport();
      void flow.setViewport({ x: v.x + dx, y: v.y + dy, zoom: v.zoom }, { duration: 220 });
    }, 140);
    return () => clearTimeout(timer);
  }, [id, flow, store]);
  return null;
}

/**
 * The header above the canvas grows and shrinks: with the Changes switch, with "Show more". When that changes
 * the height of the canvas, the conversation is fitted into it again, so no card ends up cut off at the bottom.
 */
function RefitOnHeight() {
  const flow = useReactFlow();
  const store = useStoreApi();
  useEffect(() => {
    let timer = 0;
    let watch: ResizeObserver | undefined;
    // The canvas knows its own element only after it has been drawn.
    const start = window.setTimeout(() => {
      const pane = store.getState().domNode;
      if (!pane) return;
      let last = pane.clientHeight;
      watch = new ResizeObserver(() => {
        if (Math.abs(pane.clientHeight - last) < 2) return;
        last = pane.clientHeight;
        // The header slides over several frames: fit once it has stopped.
        window.clearTimeout(timer);
        timer = window.setTimeout(() => { void flow.fitView({ padding: 0.18, maxZoom: 1, duration: 250 }); }, 150);
      });
      watch.observe(pane);
    }, 0);
    return () => { window.clearTimeout(start); window.clearTimeout(timer); watch?.disconnect(); };
  }, [flow, store]);
  return null;
}

/** The card under the pointer, ignoring the one being dragged. */
function cardAt(event: unknown, dragged: string): string | null {
  const e = event as { clientX?: number; clientY?: number; touches?: ArrayLike<{ clientX: number; clientY: number }> };
  const p = typeof e.clientX === 'number' ? e : e.touches?.[0];
  if (!p || typeof p.clientX !== 'number' || typeof p.clientY !== 'number') return null;
  for (const el of document.elementsFromPoint(p.clientX, p.clientY)) {
    const id = el.closest('.react-flow__node')?.getAttribute('data-id');
    if (id && id !== dragged) return id;
  }
  return null;
}

export function Diagram({ dialogueId, character, tree, edits, selected, onSelect, marks, changed, edited }: {
  dialogueId: string; character: string; tree: Tree; edits: ExchangeEdits; selected: string | null; onSelect: (key: string | null) => void;
  marks?: Map<string, Mark>;
  /** Changed a moment ago: these flash. */
  changed: ReadonlySet<string>;
  /** New or changed since the author last accepted: these keep a mark. */
  edited: ReadonlyMap<string, RowChange>;
}) {
  const rem = useRemPx();
  const [sizes, setSizes] = useState<ReadonlyMap<string, { width: number; height: number }>>(new Map());
  const [drag, setDrag] = useState<{ id: string; x: number; y: number } | null>(null);
  const [drop, setDrop] = useState<{ id: string; ok: boolean } | null>(null);
  const landing = useRef<typeof drop>(null); // the same, readable before the next render
  const { add } = edits;
  const onAdd = useCallback<Add>((parent, kind) => add(parent, kind), [add]);

  const places = useMemo(() => {
    const size = (id: string, guess: { width: number; height: number }) => ({ width: guess.width, height: (sizes.get(id)?.height ?? guess.height * rem) / rem });
    return layoutTree(tree, size(START, START_CARD), (key) => size(key, CARD), GAP);
  }, [tree, sizes, rem]);

  // Card contents are kept apart from positions, so dragging one card does not redraw the others.
  const contents = useMemo(
    () => new Map(tree.order.map((t) => [t.row.key, { row: t.row, mark: marks?.get(t.row.key), flash: changed.has(t.row.key), edit: edited.get(t.row.key), add: onAdd } satisfies ExchangeData])),
    [tree, marks, changed, edited, onAdd],
  );
  const empty = tree.order.length === 0;
  const start = useMemo<StartData>(() => ({ character, empty, add: onAdd }), [character, empty, onAdd]);

  const nodes = useMemo<AnyNode[]>(() => {
    const dropClass = (id: string) => (drop?.id === id ? (drop.ok ? 'is-drop' : 'is-refused') : undefined);
    return [
      { id: START, type: 'start', position: toPx(places.start, rem), data: start, measured: sizes.get(START), draggable: false, selectable: false, className: dropClass(START) },
      ...tree.order.map((t): AnyNode => {
        const id = t.row.key;
        return {
          id, type: 'exchange', data: contents.get(id) as ExchangeData, measured: sizes.get(id), selected: selected === id, className: dropClass(id),
          position: drag?.id === id ? { x: drag.x, y: drag.y } : toPx(places.at.get(id) ?? { x: 0, y: 0 }, rem),
          zIndex: drag?.id === id ? 2000 : undefined,
        };
      }),
    ];
  }, [tree, places, contents, start, sizes, selected, drag, drop, rem]);

  const edges = useMemo<BadgerEdgeType[]>(() => tree.order.map((t) => ({
    id: `${t.parent ?? START}>${t.row.key}`, type: 'badger', source: t.parent ?? START, target: t.row.key, selectable: false, focusable: false,
    data: { dim: contents.get(t.row.key)?.mark === 'later' },
  })), [tree, contents]);

  const onNodesChange = useCallback((changes: NodeChange<AnyNode>[]) => {
    const measured = changes.flatMap((c) => (c.type === 'dimensions' && c.dimensions ? [[c.id, c.dimensions] as const] : []));
    if (measured.length) setSizes((before) => new Map([...before, ...measured]));
    for (const c of changes) {
      if (c.type === 'position' && c.dragging && c.position) setDrag({ id: c.id, x: c.position.x, y: c.position.y });
      else if (c.type === 'select' && c.selected) onSelect(c.id); // Enter on a focused card
    }
  }, [onSelect]);

  const onNodeDrag = useCallback<OnNodeDrag<AnyNode>>((event, node) => {
    const id = cardAt(event, node.id);
    const same = id === (tree.byKey.get(node.id)?.parent ?? START);
    const next = !id || same ? null : { id, ok: canFollow(tree, node.id, id === START ? undefined : id) };
    landing.current = next;
    setDrop((cur) => (cur?.id === next?.id && cur?.ok === next?.ok ? cur : next));
  }, [tree]);

  const onNodeDragStop = useCallback<OnNodeDrag<AnyNode>>((_, node) => {
    const to = landing.current;
    landing.current = null;
    setDrag(null);
    setDrop(null);
    if (!to) return;
    if (to.ok) edits.move(node.id, to.id === START ? undefined : to.id);
    else toast('An exchange cannot come after its own follow-up', { icon: 'CircleX', key: 'dlg-loop' });
  }, [edits]);

  return (
    <BadgerCanvas<AnyNode, BadgerEdgeType>
      className="dlg-canvas"
      nodes={nodes} edges={edges} nodeTypes={NODE_TYPES} fitKey={dialogueId}
      onNodesChange={onNodesChange} onNodeDrag={onNodeDrag} onNodeDragStop={onNodeDragStop}
      onNodeClick={(_, node) => { if (node.id !== START) onSelect(node.id); else if (character) openEntity(character); }}
      onPaneClick={() => onSelect(null)}
      selectNodesOnDrag={false} nodeDragThreshold={6} zoomOnDoubleClick={false}
      multiSelectionKeyCode={null} selectionKeyCode={null} ariaLabelConfig={ARIA}
    >
      <KeepInView id={selected} />
      <RefitOnHeight />
    </BadgerCanvas>
  );
}
