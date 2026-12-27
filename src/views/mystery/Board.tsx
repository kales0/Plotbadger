// The board: clues, what they add up to, the secrets they point at, and where each secret comes out.
// Drag from one card to another to join them; click a line to remove it; click a card to read it.

import { useCallback, useMemo, useState } from 'react';
import type { Connection, Edge, OnConnectEnd } from '@xyflow/react';
import type { Hue } from '../../../shared/types.ts';
import { ARROW, BadgerCanvas, toPx, useRemPx } from '../../canvas/index.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { openEntity } from '../../lib/router.ts';
import { cx } from '../../lib/util.ts';
import { addTo, deduceFrom, removeFrom, removeReveal, setReveal } from './actions.ts';
import { BOARD_EDGES, BOW_ROOM, WORD_ROW } from './boardEdge.tsx';
import type { BoardLineData, BoardLineType } from './boardEdge.tsx';
import { BOARD_NODES, BoardContext } from './boardNodes.tsx';
import type { BoardApi, BoardNode } from './boardNodes.tsx';
import { FRAME_SIDE, layoutBoard, routeLines, WIDTH } from './layout.ts';
import type { ActRow, BoardLine } from './layout.ts';
import { CenterOn, FirstView, LinkLine, PointPopover, pointAnchor, readDrop, useMeasured } from './linkKit.tsx';
import type { Box, PointAsk } from './linkKit.tsx';
import { clueLoose, clueWarnings, related, secretWarnings } from './model.ts';
import type { Mystery, Shown } from './model.ts';

const ESTIMATE = { clue: 6.5, secret: 8, beat: 2.75 } as const;
type Kind = keyof typeof ESTIMATE;

interface Line extends BoardLine { word: string; wordAt: NonNullable<BoardLineData['wordAt']>; arrow: boolean; line?: BoardLineData['line']; hue?: Hue }

const kindOf = (m: Mystery, id: string | null | undefined): Kind | null =>
  (!id ? null : m.clues.has(id) ? 'clue' : m.secrets.has(id) ? 'secret' : m.rank.has(id) ? 'beat' : null);

/** Lines can be drawn in either direction between a clue and a secret, or a secret and a beat. */
const canJoin = (a: Kind | null, b: Kind | null): boolean =>
  !!a && !!b && ((a === 'clue' && b === 'clue') || (a !== b && (a === 'secret' || b === 'secret')));

export interface BoardProps {
  m: Mystery;
  shown: Shown;
  /** Acts with the beats that belong on the board. */
  acts: ActRow[];
  /** Acts with every beat, on show while a secret is being dragged to one. */
  everyAct: ActRow[];
  regionIds: (string | null)[];
  nameOf: (id: string) => string;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Changes when filters do, so the canvas fits what is left. */
  fitKey: string;
  focus: { id: string | null; at: number };
  api: BoardApi;
}

export function Board({ m, shown, acts, everyAct, regionIds, nameOf, selected, onSelect, fitKey, focus, api }: BoardProps) {
  const rem = useRemPx();
  const story = useViewFocus();
  const [sizes, onNodesChange] = useMeasured();
  const [ask, setAsk] = useState<PointAsk | null>(null);
  const [linking, setLinking] = useState<Kind | null>(null);

  const rows = linking === 'secret' ? everyAct : acts;
  const heightOf = useCallback((id: string): number => {
    const size = sizes.get(id);
    return size ? size.height / rem : ESTIMATE[kindOf(m, id) ?? 'beat'];
  }, [m, sizes, rem]);
  const board = useMemo(() => layoutBoard(m, shown, rows, regionIds, heightOf), [m, shown, rows, regionIds, heightOf]);

  const found = useMemo(() => {
    const count = new Map<string, number>();
    for (const id of shown.clues) { const at = m.clues.get(id)!.foundIn; if (at) count.set(at, (count.get(at) ?? 0) + 1); }
    return count;
  }, [m, shown]);

  const lit = useMemo(() => (selected && board.at.has(selected) ? related(m, selected) : null), [m, selected, board]);

  const nodes = useMemo(() => {
    const out: BoardNode[] = [];
    for (const r of board.regions) {
      out.push({ id: r.key, type: 'region', position: toPx(r, rem), width: r.width * rem, height: r.height * rem, zIndex: -1, data: { caseId: r.caseId }, measured: sizes.get(r.key) });
    }
    for (const c of board.captions) out.push({ id: c.key, type: 'caption', position: toPx(c.at, rem), data: { text: c.text, width: c.width }, measured: sizes.get(c.key) });
    for (const a of board.acts) out.push({ id: a.key, type: 'caption', position: toPx(a.at, rem), data: { text: 'No act', actId: a.actId, width: WIDTH.beat }, measured: sizes.get(a.key) });
    for (const [id, at] of board.at) {
      const base = { id, position: toPx(at, rem), measured: sizes.get(id), selected: id === selected };
      const dim = lit ? !lit.has(id) : undefined;
      const clue = m.clues.get(id);
      const secret = m.secrets.get(id);
      if (clue) out.push({ ...base, type: 'clue', data: { id, dim, herring: clue.herring, reasons: [...clueWarnings(clue, nameOf), ...(clueLoose(clue, m) ? ['Points to nothing'] : [])].join('\n') } });
      else if (secret) out.push({ ...base, type: 'secret', data: { id, dim, support: secret.support.length, reasons: secretWarnings(secret).join('\n'), out: !!secret.out } });
      else out.push({ ...base, type: 'beat', data: { id, dim, clues: found.get(id) ?? 0 } });
    }
    return out;
  }, [board, rem, sizes, selected, lit, m, nameOf, found]);

  // Every line between two cards that are on the board. An arrow runs from left to right and has its word at its head.
  const lines = useMemo(() => {
    const out: Line[] = [];
    const on = (id: string): boolean => board.at.has(id);
    for (const c of m.clues.values()) {
      if (!on(c.id)) continue;
      for (const s of c.pointsTo) if (on(s)) out.push({ id: `points|${c.id}|${s}`, source: c.id, target: s, arrow: true, wordAt: 'end', word: c.herring ? 'seems to point to' : 'points to', line: c.herring ? 'dotted' : undefined });
      for (const f of c.from) if (on(f)) out.push({ id: `from|${f}|${c.id}`, source: f, target: c.id, arrow: true, wordAt: 'end', word: 'deduced from' });
      for (const x of c.contradicts) {
        if (!on(x)) continue;
        // Two clues of one column are joined on their left by a bow; otherwise the line runs from the left one to the right one.
        const other = m.clues.get(x)!.level;
        const [source, target] = other < c.level ? [x, c.id] : [c.id, x];
        out.push({ id: `against|${c.id}|${x}`, source, target, arrow: false, wordAt: other === c.level ? 'bow' : 'leg', word: 'contradicts', line: 'dashed', hue: 'coral' });
      }
    }
    for (const s of m.secrets.values()) for (const b of s.outs) if (on(s.id) && on(b)) out.push({ id: `out|${s.id}|${b}`, source: s.id, target: b, arrow: true, wordAt: 'end', word: 'comes out in' });
    return out;
  }, [board, m]);
  const routes = useMemo(() => routeLines(m, board.at, lines, heightOf), [m, board, lines, heightOf]);

  const edges = useMemo(() => {
    const drawn = lines.map((l) => {
      const on = !!lit && lit.has(l.source) && lit.has(l.target);
      return { l, on, dim: lit ? !on : story.level(l.source) === 'out' && story.level(l.target) === 'out' };
    });
    // However many arrows of one kind run into a card, their word stands beside it once. It is lit when one of them is, faint when all are.
    const shared = new Map<string, { on: boolean; dim: boolean }>();
    const words = new Map<string, string[]>();
    for (const { l, on, dim } of drawn) {
      if (l.wordAt !== 'end') continue;
      const all = shared.get(`${l.target}|${l.word}`);
      if (all) { all.on ||= on; all.dim &&= dim; continue; }
      shared.set(`${l.target}|${l.word}`, { on, dim });
      words.set(l.target, [...(words.get(l.target) ?? []), l.word]);
    }
    const said = new Set<string>();
    return drawn.map(({ l, on, dim }): BoardLineType => {
      const key = `${l.target}|${l.word}`;
      const all = l.wordAt === 'end' ? shared.get(key) : undefined;
      const first = !all || !said.has(key);
      said.add(key);
      // Where the two ends meet their cards. Arrows of one kind arrive together, each kind at the height of its own word.
      // A line without an arrow keeps a quarter of the card away from the middle, where the arrows are.
      const beside = words.get(l.target) ?? [];
      let [startDy, endDy] = [0, all ? (beside.indexOf(l.word) - (beside.length - 1) / 2) * WORD_ROW : 0];
      if (l.wordAt === 'bow') {
        // The two ends of a bow face each other.
        const down = board.at.get(l.source)!.y < board.at.get(l.target)!.y ? 1 : -1;
        [startDy, endDy] = [(down * heightOf(l.source)) / 4, (-down * heightOf(l.target)) / 4];
      } else if (l.wordAt === 'leg') [startDy, endDy] = [heightOf(l.source) / 4, heightOf(l.target) / 4];
      return {
        id: l.id, type: 'board', source: l.source, target: l.target, sourceHandle: l.wordAt === 'bow' ? 'side' : 'out', targetHandle: 'in', markerEnd: l.arrow ? ARROW : undefined, selected: on,
        data: {
          label: first ? l.word : undefined, line: l.line, hue: l.hue, dim, wordAt: l.wordAt, startDy: startDy * rem, endDy: endDy * rem,
          via: routes.get(l.id)?.map((c) => ({ from: c.from * rem, to: c.to * rem, y: c.y * rem })),
          // Beside a secret the word stays outside the frame of its case.
          wordGap: m.secrets.has(l.target) ? FRAME_SIDE + 0.5 : undefined, wordOn: all?.on ?? on, wordDim: all?.dim ?? dim,
        },
      };
    });
  }, [lines, routes, lit, story, rem, board, heightOf, m]);

  // A bow reaches out to the left of its column; the first view has to leave room for the ones on the first column.
  const bows = useMemo(() => lines.filter((l) => l.wordAt === 'bow').map((l): Box => {
    const [a, b] = [board.at.get(l.source)!, board.at.get(l.target)!];
    const [top, bottom] = [Math.min(a.y, b.y), Math.max(a.y + heightOf(l.source), b.y + heightOf(l.target))];
    return { x: (a.x - BOW_ROOM) * rem, y: top * rem, w: BOW_ROOM * rem, h: (bottom - top) * rem };
  }), [lines, board, heightOf, rem]);

  const isValid = useCallback((c: Connection | Edge) => c.source !== c.target && canJoin(kindOf(m, c.source), kindOf(m, c.target)), [m]);

  const join = useCallback<OnConnectEnd>((event, state) => {
    setLinking(null);
    const drop = readDrop(event, state);
    if (!drop) return;
    const { from, to } = drop;
    const a = kindOf(m, from);
    const b = kindOf(m, to);
    if (a === 'clue' && b === 'clue') {
      setAsk({
        anchor: drop.anchor,
        title: <>How does <span className="strong">{nameOf(to)}</span> relate to <span className="strong">{nameOf(from)}</span>?</>,
        choices: [
          { label: 'Deduced from it', icon: 'Lightbulb', run: () => deduceFrom(to, from) },
          { label: 'Contradicts it', icon: 'Unplug', run: () => addTo(to, 'contradicts', from) },
        ],
      });
    } else if (a === 'clue') addTo(from, 'pointsTo', to);
    else if (b === 'clue') addTo(to, 'pointsTo', from);
    else if (a === 'secret') setReveal(from, to);
    else setReveal(to, from);
  }, [m, nameOf]);

  const askRemove = useCallback((event: React.MouseEvent, edge: BoardLineType) => {
    const [kind, a, b] = edge.id.split('|');
    const strong = (id: string) => <span className="strong">{nameOf(id)}</span>;
    const [title, run] = kind === 'points' ? [<>{strong(a)} points to {strong(b)}</>, () => removeFrom(a, 'pointsTo', b)] as const
      : kind === 'from' ? [<>{strong(b)} is deduced from {strong(a)}</>, () => removeFrom(b, 'derivedFrom', a)] as const
        : kind === 'against' ? [<>{strong(a)} contradicts {strong(b)}</>, () => removeFrom(a, 'contradicts', b)] as const
          : [<>{strong(a)} comes out in {strong(b)}</>, () => removeReveal(a, b)] as const;
    setAsk({ anchor: pointAnchor(event.clientX, event.clientY), title, choices: [{ label: 'Remove line', icon: 'Trash2', danger: true, run }] });
  }, [nameOf]);

  return (
    <BoardContext.Provider value={api}>
      <div className={cx('view-canvas lnk-canvas mys-board', linking && 'is-linking')} data-from={linking ?? undefined}>
        <BadgerCanvas<BoardNode, BoardLineType>
          nodes={nodes}
          edges={edges}
          nodeTypes={BOARD_NODES}
          edgeTypes={BOARD_EDGES}
          onNodesChange={onNodesChange}
          openOnClick={false}
          nodesDraggable={false}
          nodesFocusable={false}
          edgesFocusable={false}
          elementsSelectable={false}
          zoomOnDoubleClick={false}
          nodesConnectable
          connectOnClick={false}
          connectionDragThreshold={6}
          connectionLineComponent={LinkLine as never}
          isValidConnection={isValid}
          onConnectStart={(_, p) => setLinking(kindOf(m, p.nodeId))}
          onConnectEnd={join}
          onNodeClick={(_, n) => onSelect(kindOf(m, n.id) ? n.id : null)}
          onNodeDoubleClick={(_, n) => { if (kindOf(m, n.id)) openEntity(n.id); }}
          onEdgeClick={askRemove}
          onPaneClick={() => onSelect(null)}
          minimap={nodes.length > 40}
        >
          <FirstView fitKey={`${fitKey}|${sizes.size > 0}`} beside={bows} />
          <CenterOn id={focus.id} at={focus.at} />
        </BadgerCanvas>
        <PointPopover ask={ask} onClose={() => setAsk(null)} />
      </div>
    </BoardContext.Provider>
  );
}
