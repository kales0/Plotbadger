// How it holds together: foundations on the left, what follows from them to the right, tensions dashed.
// A fact that is only in tension with another hangs under it, outside the order of the columns.
// Facts not tied to any other stand below, in columns by category.

import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { BaseEdge, EdgeLabelRenderer, Handle, Position } from '@xyflow/react';
import type { Edge, EdgeProps, Node, NodeProps, OnConnectEnd } from '@xyflow/react';
import { optionLabel } from '../../../shared/options.ts';
import { ARROW, BadgerCanvas, toPx, useRemPx } from '../../canvas/index.ts';
import { MarkdownEditor, quickCreate, ReviewDot, useFieldOptions, useFlash, usePlainText } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useFocusFade, useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, asStrings, cx, remPx } from '../../lib/util.ts';
import { Button, Chip, EmptyState, Icon, IconButton, OptionSelect, Popover, SearchInput, Toggle } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { KeepInView, PanelSplit, pointAnchor } from '../graph/canvasTools.tsx';
import { useMeasured } from '../mystery/linkKit.tsx';
import { bow, pathOf, through } from '../mystery/routing.ts';
import type { Crossing, Cubic } from '../mystery/routing.ts';
import { FactSheet } from './FactSheet.tsx';
import { FilterMenu } from './FilterMenu.tsx';
import { addFoundation, addTension, CATEGORY, categoryHue, categoryIcon, CERTAINTIES, removeFoundation, removeTension, restsOnDeep, setField } from './loreModel.ts';
import type { Fact, Lore } from './loreModel.ts';
import { arrangeLore, bowOut, FACT_W } from './mapLayout.ts';
import type { MapLine } from './mapLayout.ts';

type FactNodeType = Node<{ id: string; fact?: Fact; dim?: boolean; onFollow: (id: string) => void }, 'fact'>;

const FactNode = memo(function FactNode({ data, selected }: NodeProps<FactNodeType>) {
  const { id, fact } = data;
  const e = useEntity(id);
  const flash = useFlash(id);
  const fade = useFocusFade(id, data.dim);
  const summary = usePlainText(e?.summary);
  const certainty = asString(e?.certainty);
  const category = asString(e?.category);
  const cut = e?.status === 'cut';
  const sure = cut ? undefined : CERTAINTIES.find((c) => c.value === certainty);
  return (
    <div className={cx('cv-node lore-node', certainty === 'established' && !cut ? 'is-established' : 'is-tentative', selected && 'is-selected', fade, cut && 'is-cut', flash && 'flash')}
      data-hue={categoryHue(category)} style={{ width: `${FACT_W}rem` }}>
      <Handle id="in" type="target" position={Position.Left} className="cv-handle" isConnectable={false} />
      <Handle id="out" type="source" position={Position.Right} className="cv-handle" isConnectable={false} />
      <Handle id="in-right" type="target" position={Position.Right} className="cv-handle" isConnectable={false} />
      <Handle id="out-left" type="source" position={Position.Left} className="cv-handle" isConnectable={false} />
      {fact && <Handle id="grab" type="source" position={Position.Right} className="lore-grab" />}
      <div className="cv-node-head">
        <span className="cv-node-name ent-name clamp-3">{asString(e?.name) || id}</span>
        <span className="lore-over"><ReviewDot id={id} small /></span>
      </div>
      {summary && <div className="cv-node-summary clamp-4">{summary}</div>}
      {fact?.weak.map((w) => <div key={w.id} className="lore-node-weak"><Icon name="TriangleAlert" size="sm" /><span className="clamp-2">Rests on “{w.name}”, which {w.why}</span></div>)}
      <div className="cv-node-foot">
        <Chip hue={categoryHue(category)} icon={categoryIcon(category)}>{optionLabel(CATEGORY, category) || 'No category'}</Chip>
        <Chip outline icon={certainty === 'open' && !cut ? 'CircleHelp' : undefined} hue={sure?.hue}>{cut ? 'Cut' : sure?.label ?? 'No certainty set'}</Chip>
        {fact && fact.tensions.length > 0 && <Chip hue="coral" icon="Zap">In tension</Chip>}
        {fact?.bare && <span className="meta">Unreasoned</span>}
      </div>
      {fact && <IconButton icon="Plus" size="sm" variant="soft" label="Add a fact that follows from this" className="lore-follow" onClick={(ev) => { ev.stopPropagation(); data.onFollow(id); }} />}
    </div>
  );
});

type HeadNodeType = Node<{ label: string; category: string; count: number }, 'category'>;
const HeadNode = memo(function HeadNode({ data }: NodeProps<HeadNodeType>) {
  return <div className="lore-map-head" data-hue={categoryHue(data.category)}><Icon name={categoryIcon(data.category)} /><span className="title">{data.label}</span><span className="meta">{data.count}</span></div>;
});
const LooseNode = memo(function LooseNode() { return <div className="lore-map-loose title">Not connected to another fact</div>; });

const nodeTypes = { fact: FactNode, category: HeadNode, loose: LooseNode };

interface LineData extends Record<string, unknown> {
  tension: boolean; shaky: boolean; dim: boolean;
  /** across: left to right between two columns. bow: two facts of one column, out on their right. down: straight down to the fact hung under this one. */
  shape: MapLine['shape'];
  /** For `down`: where the line runs, in px. */
  drop?: { x: number; y1: number; y2: number };
  /** How far below the middle of its card each end meets the edge, in px. */
  startDy: number; endDy: number;
  /** Level stretches through the columns in between, from left to right, in px (drawLines in mapLayout.ts). */
  via: Crossing[];
  /** Where the words stand, in px: `end` is their right end, `middle` their centre. Without it another line carries the words. */
  word?: { x: number; y: number; at: 'end' | 'middle' };
  /** Words that stand for several lines are lit when one of them is, and faint when all of them are. */
  wordOn: boolean; wordDim: boolean;
}
type LineType = Edge<LineData, 'line'>;
const FactLine = memo(function FactLine({ sourceX, sourceY, targetX, targetY, data, markerStart, markerEnd, selected }: EdgeProps<LineType>) {
  const rem = remPx();
  const [startY, endY] = [sourceY + (data?.startDy ?? 0), targetY + (data?.endDy ?? 0)];
  const drop = data?.drop;
  const line: Cubic[] = drop ? [[[drop.x, drop.y1], [drop.x, drop.y1], [drop.x, drop.y2], [drop.x, drop.y2]]]
    : data?.shape === 'bow' ? [bow([sourceX, startY], [targetX, endY], Math.max(sourceX, targetX) + bowOut((endY - startY) / rem) * rem)]
      : through([sourceX, startY], (data?.via ?? []).filter((v) => v.from > sourceX && v.to < targetX), [targetX, endY]);
  const word = data?.word;
  return (
    <>
      <BaseEdge path={pathOf(line)} markerStart={markerStart} markerEnd={markerEnd} interactionWidth={18}
        className={cx('cv-edge', data?.tension ? 'lore-tension' : data?.shaky && 'cv-edge-dotted', selected && !data?.tension && 'is-selected', data?.dim && 'is-dim')} />
      {word && (
        <EdgeLabelRenderer>
          <div className={cx('cv-edge-label', data.wordOn && 'is-selected', data.wordDim && 'is-dim')} data-hue={data.tension ? 'coral' : undefined}
            style={{ transform: `translate(${word.at === 'end' ? '-100%' : '-50%'}, -50%) translate(${word.x}px, ${word.y}px)` }}>{data.tension ? 'in tension with' : 'rests on'}</div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});
const edgeTypes = { line: FactLine };

interface Drop { a: string; b: string; anchor: Anchor }
interface Saved { category: string[]; certainty: string[]; problems: boolean }
const START: Saved = { category: [], certainty: [], problems: false };

function Named({ id }: { id: string }) { return <span className="strong">{asString(useEntity(id)?.name) || id}</span>; }

/** After dragging one fact onto another: how do the two relate? */
function DropChoices({ drop, lore, onDone }: { drop: Drop; lore: Lore; onDone: () => void }) {
  const { a, b } = drop;
  const pick = (run: () => void) => () => { run(); onDone(); };
  const rests = (x: string, on: string) => {
    const already = lore.byId.get(x)?.restsOn.includes(on);
    const circle = !already && restsOnDeep(on, x, lore);
    return (
      <button type="button" className="lore-choice" disabled={already || circle} onClick={pick(() => addFoundation(x, on))}>
        <Icon name="ArrowRight" /><span><Named id={x} /> rests on <Named id={on} />{(already || circle) && <span className="meta lore-choice-note">{already ? 'Already linked' : 'It already works the other way round'}</span>}</span>
      </button>
    );
  };
  const clash = !!lore.byId.get(a)?.tensions.includes(b);
  return (
    <div className="lore-choices">
      {rests(a, b)}
      {rests(b, a)}
      <button type="button" className="lore-choice" disabled={clash} onClick={pick(() => addTension(a, b))}>
        <span className="lore-clash"><Icon name="Zap" /></span><span><Named id={a} /> and <Named id={b} /> are in tension{clash && <span className="meta lore-choice-note">Already linked</span>}</span>
      </button>
    </div>
  );
}

function FactPanel({ fact, onPick, onClose }: { fact: Fact; onPick: (id: string) => void; onClose: () => void }) {
  const { id, e } = fact;
  return (
    <div className="lore-panel" key={id}>
      <div className="row gap-2">
        <OptionSelect label="Certainty" placeholder="Certainty…" value={fact.certainty || undefined} options={CERTAINTIES} onChange={(v) => setField(id, 'certainty', v)} />
        <ReviewDot id={id} />
        <span className="spacer" />
        <IconButton icon="PanelRight" size="sm" label="Open in panel" onClick={() => openEntity(id)} />
        <IconButton icon="X" size="sm" label="Close (Esc)" onClick={onClose} />
      </div>
      <MarkdownEditor singleLine className="title" label="Name" value={e.name} placeholder="Name" onChange={(v) => (v.trim() ? patchEntity(id, { name: v.trim() }) : undefined)} />
      <MarkdownEditor label="The fact" value={e.summary} placeholder="Write the fact" onChange={(v) => patchEntity(id, { summary: v.trim() ? v : null })} />
      <FactSheet fact={fact} onPick={onPick} onCreated={onPick} />
    </div>
  );
}

export function LoreMap({ lore, selected, onSelect, bar }: {
  lore: Lore; selected: string | null; onSelect: (id: string | null) => void;
  /** The place in the page's toolbar where the search and filters go. */
  bar: HTMLElement | null;
}) {
  const rem = useRemPx();
  const [saved, setSaved] = usePref<Partial<Saved>>('lore.map', START);
  const filter = useMemo(() => ({ category: asStrings(saved?.category), certainty: asStrings(saved?.certainty), problems: saved?.problems === true }), [saved]);
  const update = (patch: Partial<Saved>) => setSaved({ ...filter, ...patch });
  const [text, setText] = useState('');
  const search = useDeferredValue(text);
  const [drop, setDrop] = useState<Drop | null>(null);
  const [line, setLine] = useState<{ from: string; to: string; tension: boolean; anchor: Anchor } | null>(null);

  const chosen = selected ? lore.byId.get(selected) : undefined;
  useEscape(!!chosen, () => onSelect(null));

  const make = useCallback(async (preset: Preset, then?: (id: string) => void) => {
    const e = await quickCreate('lore', preset);
    if (e) { then?.(e.id); onSelect(e.id); }
  }, [onSelect]);
  const follow = useCallback((id: string) => {
    const category = lore.byId.get(id)?.category;
    void make({ dependsOn: [id], ...(category ? { category } : {}) });
  }, [make, lore]);

  const focus = useStoryFocus();
  const view = useViewFocus();
  const categories = useFieldOptions(CATEGORY);
  // Cards are laid out by the height the browser gave them, so a long name or a second row of chips never makes two touch.
  const [sizes, onNodesChange] = useMeasured();
  const plan = useMemo(() => arrangeLore(lore, { ...filter, search }, categories, focus, view, (id) => { const size = sizes.get(id); return size ? size.height / rem : undefined; }),
    [lore, filter, search, categories, focus, view, sizes, rem]);
  const nodes = useMemo<Node[]>(() => [
    ...(plan.looseY === null ? [] : [{ id: 'loose', type: 'loose', position: toPx({ x: 0, y: plan.looseY }, rem), measured: sizes.get('loose'), data: {} }]),
    ...plan.heads.map((h) => ({ id: `head:${h.key}`, type: 'category', position: toPx(h, rem), measured: sizes.get(`head:${h.key}`), data: { label: h.label, category: h.category, count: h.count } })),
    ...plan.spots.map((s) => ({ id: s.id, type: 'fact', position: toPx(s, rem), measured: sizes.get(s.id), selected: s.id === selected, data: { id: s.id, fact: lore.byId.get(s.id), dim: s.dim || !!search ? s.dim : undefined, onFollow: follow } })),
  ], [plan, rem, selected, lore, follow, search, sizes]);
  const edges = useMemo<Edge[]>(() => {
    const near = (l: MapLine): boolean => !!selected && (l.from === selected || l.to === selected);
    // One "rests on" stands for all the lines into a fact: lit when one of them is, faint when all of them are.
    const shared = new Map<string, { on: boolean; dim: boolean }>();
    for (const l of plan.lines) {
      if (!l.shares) continue;
      const all = shared.get(l.shares);
      if (all) { all.on ||= near(l); all.dim &&= l.dim; } else shared.set(l.shares, { on: near(l), dim: l.dim });
    }
    return plan.lines.map((l): LineType => {
      const tension = l.kind === 'tension';
      const all = l.shares ? shared.get(l.shares) : undefined;
      // An arrow points at the foundation, so that line and words read the same way: this rests on that.
      const arrow = tension ? undefined : ARROW;
      return {
        id: l.id, type: 'line', source: l.source, target: l.target, selected: near(l),
        // From the right of the fact on the left to the left of the fact on the right; within one column, right to right.
        // A line straight down is drawn from where the two cards stand, whatever handles it is tied to.
        sourceHandle: 'out', targetHandle: l.shape === 'bow' ? 'in-right' : 'in',
        markerStart: l.source === l.from ? arrow : undefined, markerEnd: l.source === l.from ? undefined : arrow,
        data: {
          tension, dim: l.dim, shape: l.shape, drop: l.drop && { x: l.drop.x * rem, y1: l.drop.y1 * rem, y2: l.drop.y2 * rem }, startDy: l.startDy * rem, endDy: l.endDy * rem, shaky: l.kind === 'rests' && !!lore.byId.get(l.to)?.weak.some((w) => w.id === l.from),
          via: l.via.map((c) => ({ from: c.from * rem, to: c.to * rem, y: c.y * rem })),
          word: l.word && { ...l.word, x: l.word.x * rem, y: l.word.y * rem }, wordOn: all?.on ?? near(l), wordDim: all?.dim ?? l.dim,
        },
      };
    });
  }, [plan, lore, selected, rem]);

  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    const from = state.fromNode?.id;
    if (!from) return;
    const p = 'changedTouches' in event ? event.changedTouches[0] : event;
    // The fact under the pointer, wherever on the card it was dropped.
    const to = document.elementFromPoint(p.clientX, p.clientY)?.closest<HTMLElement>('.react-flow__node-fact')?.dataset.id;
    if (to && to !== from && lore.byId.has(to)) setDrop({ a: from, b: to, anchor: pointAnchor(event) });
  }, [lore]);

  const filtering = filter.category.length > 0 || filter.certainty.length > 0 || filter.problems;
  const clear = () => { setText(''); setSaved(START); };
  return (
    <div className="lore-tab">
      {bar && createPortal(<>
        <SearchInput value={text} onChange={setText} placeholder="Search lore" />
        <FilterMenu label="Category" options={categories} value={filter.category} onChange={(category) => update({ category })} />
        <FilterMenu label="Certainty" options={CERTAINTIES} value={filter.certainty} onChange={(certainty) => update({ certainty })} />
        <Toggle checked={filter.problems} onChange={(problems) => update({ problems })} label="Only problems" />
        {(filtering || text) && <Button size="sm" variant="ghost" icon="X" onClick={clear}>Clear</Button>}
        <span className="spacer" />
        <span className="meta">{plan.matching === lore.facts.length ? `${plan.matching} facts` : `${plan.matching} of ${lore.facts.length}`}</span>
        <Button size="sm" icon="Plus" onClick={() => { void make(filter.category.length === 1 ? { category: filter.category[0] } : {}); }}>Fact</Button>
      </>, bar)}
      <div className="lore-map">
        <PanelSplit prefKey="lore" defaultWidth={28} panel={chosen ? <FactPanel fact={chosen} onPick={(id) => (lore.byId.has(id) ? onSelect(id) : openEntity(id))} onClose={() => onSelect(null)} /> : null}>
          {plan.matching === 0 ? <EmptyState icon="Search" title={filter.problems && !filter.category.length && !filter.certainty.length ? 'No problems' : 'Nothing matches'} actions={<Button onClick={clear}>Clear filters</Button>} /> : (
            <BadgerCanvas<Node, Edge>
              nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
              fitKey={`${plan.spots.length}|${filter.category.join()}|${filter.certainty.join()}|${filter.problems}|${focus.label}|${sizes.size > 0}`}
              nodesDraggable={false} nodesConnectable elementsSelectable={false} nodesFocusable={false} edgesFocusable={false} connectOnClick={false} zoomOnDoubleClick={false}
              connectionDragThreshold={5}
              onConnectEnd={onConnectEnd}
              onNodeClick={(_, n) => { if (n.type === 'fact') { if (lore.byId.has(n.id)) onSelect(n.id); else openEntity(n.id); } }}
              onNodeDoubleClick={(_, n) => { if (n.type === 'fact') openEntity(n.id); }}
              onEdgeClick={(ev, edge) => { const l = plan.lines.find((x) => x.id === edge.id); if (l) setLine({ from: l.from, to: l.to, tension: l.kind === 'tension', anchor: pointAnchor(ev) }); }}
              onPaneClick={() => onSelect(null)}
            >
              <KeepInView id={chosen?.id} />
            </BadgerCanvas>
          )}
        </PanelSplit>
      </div>
      <Popover open={!!drop} onClose={() => setDrop(null)} anchor={drop?.anchor ?? null} width="22rem" label="How do these facts relate?">
        {drop && <DropChoices drop={drop} lore={lore} onDone={() => setDrop(null)} />}
      </Popover>
      <Popover open={!!line} onClose={() => setLine(null)} anchor={line?.anchor ?? null} width="20rem" label="Line">
        {line && (
          <div className="lore-linepop">
            <p>{line.tension ? <><Named id={line.from} /> is in tension with <Named id={line.to} /></> : <><Named id={line.to} /> rests on <Named id={line.from} /></>}</p>
            <Button size="sm" variant="danger" icon="Unplug" onClick={() => { if (line.tension) removeTension(line.from, line.to); else removeFoundation(line.to, line.from); setLine(null); }}>Remove line</Button>
          </div>
        )}
      </Popover>
    </div>
  );
}
