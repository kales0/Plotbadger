// How it holds together: foundations on the left, what follows from them to the right, tensions dashed.
// Facts not tied to any other stand below, in columns by category.

import { memo, useCallback, useDeferredValue, useMemo, useState } from 'react';
import { BaseEdge, EdgeLabelRenderer, getBezierPath, Handle, Position } from '@xyflow/react';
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
import { Button, Chip, EmptyState, Icon, IconButton, OptionSelect, Popover, SearchInput, Toggle, Toolbar } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { bowed, KeepInView, PanelSplit, pointAnchor, useMeasured } from '../graph/canvasTools.tsx';
import { FactSheet } from './FactSheet.tsx';
import { FilterMenu } from './FilterMenu.tsx';
import { addFoundation, addTension, CATEGORY, categoryHue, categoryIcon, CERTAINTIES, removeFoundation, removeTension, restsOnDeep, setField } from './loreModel.ts';
import type { Fact, Lore } from './loreModel.ts';
import { arrangeLore, FACT_W } from './mapLayout.ts';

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

type LineType = Edge<{ tension: boolean; shaky: boolean; dim: boolean }, 'line'>;
const FactLine = memo(function FactLine({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected, markerStart }: EdgeProps<LineType>) {
  const bow = sourcePosition === targetPosition ? bowed(sourceX, sourceY, targetY, sourcePosition === Position.Left ? 'left' : 'right', 1.75 * remPx()) : null;
  const [curve, midX, midY] = getBezierPath({ sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition });
  const words = data?.tension ? 'in tension with' : 'rests on';
  return (
    <>
      <BaseEdge path={bow?.path ?? curve} markerStart={markerStart} interactionWidth={18}
        className={cx('cv-edge', data?.tension ? 'lore-tension' : data?.shaky && 'cv-edge-dotted', selected && !data?.tension && 'is-selected', data?.dim && 'is-dim')} />
      <EdgeLabelRenderer>
        <div className={cx('cv-edge-label', selected && 'is-selected', data?.dim && 'is-dim')} data-hue={data?.tension ? 'coral' : undefined}
          style={{ transform: `translate(-50%, -50%) translate(${bow?.midX ?? midX}px, ${bow?.midY ?? midY}px)` }}>{words}</div>
      </EdgeLabelRenderer>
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

export function LoreMap({ lore, selected, onSelect }: { lore: Lore; selected: string | null; onSelect: (id: string | null) => void }) {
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
  const plan = useMemo(() => arrangeLore(lore, { ...filter, search }, categories, focus, view), [lore, filter, search, categories, focus, view]);
  const computed = useMemo<Node[]>(() => [
    ...(plan.looseY === null ? [] : [{ id: 'loose', type: 'loose', position: toPx({ x: 0, y: plan.looseY }, rem), data: {} }]),
    ...plan.heads.map((h) => ({ id: `head:${h.key}`, type: 'category', position: toPx(h, rem), data: { label: h.label, category: h.category, count: h.count } })),
    ...plan.spots.map((s) => ({ id: s.id, type: 'fact', position: toPx(s, rem), selected: s.id === selected, data: { id: s.id, fact: lore.byId.get(s.id), dim: s.dim || !!search ? s.dim : undefined, onFollow: follow } })),
  ], [plan, rem, selected, lore, follow, search]);
  const { nodes, onNodesChange } = useMeasured(computed);
  const across = useMemo(() => new Map(plan.spots.map((s) => [s.id, s.x])), [plan]);
  const edges = useMemo<Edge[]>(() => plan.lines.map((l) => {
    const gap = (across.get(l.to) ?? 0) - (across.get(l.from) ?? 0);
    const tension = l.kind === 'tension';
    const shaky = l.kind === 'rests' && !!lore.byId.get(l.to)?.weak.some((w) => w.id === l.from);
    const near = !!selected && (l.from === selected || l.to === selected);
    return {
      id: l.id, type: 'line', source: l.from, target: l.to, selected: near,
      // A tension joins the two sides that face each other; within one column it bows out to the right.
      sourceHandle: tension && gap < -1 ? 'out-left' : 'out', targetHandle: tension && gap < 1 ? 'in-right' : 'in',
      // Points at the foundation, so that line and words read the same way: this rests on that.
      markerStart: tension ? undefined : ARROW,
      data: { tension, shaky, dim: l.dim },
    };
  }), [plan, across, lore, selected]);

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
      <Toolbar className="lore-bar">
        <SearchInput value={text} onChange={setText} placeholder="Search lore" />
        <FilterMenu label="Category" options={categories} value={filter.category} onChange={(category) => update({ category })} />
        <FilterMenu label="Certainty" options={CERTAINTIES} value={filter.certainty} onChange={(certainty) => update({ certainty })} />
        <Toggle checked={filter.problems} onChange={(problems) => update({ problems })} label="Only problems" />
        {(filtering || text) && <Button size="sm" variant="ghost" icon="X" onClick={clear}>Clear</Button>}
        <span className="spacer" />
        <span className="meta">{plan.matching === lore.facts.length ? `${plan.matching} facts` : `${plan.matching} of ${lore.facts.length}`}</span>
        <Button size="sm" icon="Plus" onClick={() => { void make(filter.category.length === 1 ? { category: filter.category[0] } : {}); }}>Fact</Button>
      </Toolbar>
      <div className="lore-map">
        <PanelSplit prefKey="lore" defaultWidth={28} panel={chosen ? <FactPanel fact={chosen} onPick={(id) => (lore.byId.has(id) ? onSelect(id) : openEntity(id))} onClose={() => onSelect(null)} /> : null}>
          {plan.matching === 0 ? <EmptyState icon="Search" title={filter.problems && !filter.category.length && !filter.certainty.length ? 'No problems' : 'Nothing matches'} actions={<Button onClick={clear}>Clear filters</Button>} /> : (
            <BadgerCanvas<Node, Edge>
              nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
              fitKey={`${plan.spots.length}|${filter.category.join()}|${filter.certainty.join()}|${filter.problems}|${focus.label}`}
              nodesDraggable={false} nodesConnectable elementsSelectable={false} nodesFocusable={false} edgesFocusable={false} connectOnClick={false} zoomOnDoubleClick={false}
              connectionDragThreshold={5}
              onConnectEnd={onConnectEnd}
              onNodeClick={(_, n) => { if (n.type === 'fact') { if (lore.byId.has(n.id)) onSelect(n.id); else openEntity(n.id); } }}
              onNodeDoubleClick={(_, n) => { if (n.type === 'fact') openEntity(n.id); }}
              onEdgeClick={(ev, edge) => setLine({ from: edge.source, to: edge.target, tension: edge.id.includes('~'), anchor: pointAnchor(ev) })}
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
