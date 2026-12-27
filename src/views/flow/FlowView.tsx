// Story flow: the plot as a canvas of beats joined by lines, one band per act, left to right.
// Everything drawn is derived from the store on each change; only a drag in progress, card sizes and
// the selection are kept here, so edits by agents show up without disturbing what she is doing.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel } from '@xyflow/react';
import type { EdgeChange, EdgeTypes, NodeChange, NodeTypes, OnConnectEnd, ReactFlowInstance } from '@xyflow/react';
import { inBranch } from '../../../shared/graph.ts';
import type { Entity } from '../../../shared/types.ts';
import { Dock } from '../../canvas/Dock.tsx';
import { ARROW, BadgerCanvas, KeepInView, toPx, toRem, useRemPx } from '../../canvas/index.ts';
import type { Point } from '../../canvas/index.ts';
import { quickCreate } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { useEscape } from '../../lib/overlay.ts';
import { useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { usePref } from '../../lib/prefs.ts';
import { getRoute, navigate, useRoute } from '../../lib/router.ts';
import { useCollection, useIndex, useBadger } from '../../lib/store.ts';
import { asNumber, asString, asStrings, cx, remPx } from '../../lib/util.ts';
import { useFocusChange } from '../../story/focusActions.tsx';
import { useStoryModel } from '../../story/StorySpine.tsx';
import { Button, confirm, EmptyState, Icon, toast, Toolbar, ViewHeader } from '../../ui/index.ts';
import { AwayNode } from './AwayNode.tsx';
import type { AwayNodeType } from './AwayNode.tsx';
import { Bands } from './Bands.tsx';
import { BeatNode } from './BeatNode.tsx';
import type { BeatNodeType } from './BeatNode.tsx';
import { BeatReader } from './BeatReader.tsx';
import { BeatToolbar } from './BeatToolbar.tsx';
import { Camera, MIN_ZOOM } from './Camera.tsx';
import { FlowActionsProvider } from './context.ts';
import type { FlowActions } from './context.ts';
import { connect, deleteBeats, makeBeat, removeLine, rerouteThrough, reverseLine, save } from './edits.ts';
import { bandAt, layoutFlow, RANK_GAP, settle, shiftOf } from './flowLayout.ts';
import type { BeatBox, FlowLayout, Stub } from './flowLayout.ts';
import { FlowLine } from './FlowLine.tsx';
import type { FlowLineType } from './FlowLine.tsx';
import { BranchPicker, Finder } from './FlowPanels.tsx';
import {
  actOf, byOrder, differentBranches, estimateSize, LINE_LOOK, lineId, linesOf, matchesText, orderAfter, orderAtEdge, parentOf, tracePath, trail,
  usesEntry, weightOf,
} from './model.ts';
import type { Dim, Line } from './model.ts';
import { useStable } from './useStable.ts';
import './FlowView.css';

type FlowNode = BeatNodeType | AwayNodeType;

const NODE_TYPES: NodeTypes = { beat: BeatNode, away: AwayNode };
const EDGE_TYPES: EdgeTypes = { line: FlowLine };
const NO_MOVES: ReadonlyMap<string, Point> = new Map();
const NO_BEATS: Entity[] = [];
const NONE: string[] = [];
const awayId = (l: Line) => `away:${l.from}>${l.to}`;
/** Room (rem) the toolbar above a selected beat needs. */
const TOOLS_WIDTH = 24;
/** Room (rem) kept clear over a beat for its toolbar, and under it for the buttons at the foot of the canvas. */
const ABOVE = 4;
const BELOW = 3.5;
/** How long a click waits for a second one, in ms. */
const DOUBLE_CLICK = 230;

interface Size { px: { width: number; height: number }; w: number; h: number }

const round = (n: number) => Math.round(n * 100) / 100;

function readPos(v: unknown): Point | undefined {
  if (v === null || typeof v !== 'object') return undefined;
  const x = asNumber((v as { x?: unknown }).x);
  const y = asNumber((v as { y?: unknown }).y);
  return x === undefined || y === undefined ? undefined : { x, y };
}

/** How far to move something so that it lies between lo and hi. Its start wins when it does not fit. */
function nudge(start: number, size: number, lo: number, hi: number): number {
  if (start < lo) return lo - start;
  return start + size > hi ? Math.min(0, Math.max(hi - start - size, lo - start)) : 0;
}

function clientPoint(e: MouseEvent | TouchEvent): Point {
  const p = 'changedTouches' in e ? e.changedTouches[0] : e;
  return { x: p.clientX, y: p.clientY };
}

/** Keep the array identity when a selection change changes nothing. */
function applySelect(prev: string[], changes: { id: string; selected: boolean }[]): string[] {
  const next = new Set(prev);
  for (const c of changes) if (c.selected) next.add(c.id); else next.delete(c.id);
  return next.size === prev.length && prev.every((id) => next.has(id)) ? prev : [...next];
}

export default function FlowView() {
  const route = useRoute();
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const visible = useCollection('beats');
  const visibleActs = useCollection('acts');
  const rem = useRemPx();

  const [showCut, setShowCut] = usePref('flow.showCut', false);
  const [traceId, setTrace] = usePref<string | null>('flow.highlight', null);
  const [status, setStatus] = usePref<string[]>('flow.status', NONE);
  // A beat is read over the canvas, so that opens when asked for (Read, a double click, Enter) and not on a plain
  // click, which picks the beat to move it or to join it to another.
  const [reading, setReading] = useState(false);
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<string | null>(null);

  const [selected, setSelected] = useState<string[]>(NONE);
  const [selectedLines, setSelectedLines] = useState<string[]>(NONE);
  const [sizes, setSizes] = useState<Record<string, Size>>({});
  const [moves, setMoves] = useState<ReadonlyMap<string, Point>>(NO_MOVES);   // px, while dragging
  const [connecting, setConnecting] = useState(false);
  const [reveal, setReveal] = useState<{ id: string; centre: boolean; focus?: 'act' | 'beat' } | null>(null);
  const [turn, setTurn] = useState(0);
  const [readyLevel, setReadyLevel] = useState<string | null>(null);

  const wanted = route.query.in ?? '';
  const level = index.byId.get(wanted)?.type === 'beats' ? wanted : '';
  const banded = !level;

  // ── what is on this level ──
  const children = useMemo(() => {
    const out = new Map<string, Entity[]>();
    for (const b of visible) {
      if (b.status === 'cut' && !showCut) continue;
      const up = parentOf(b, index);
      out.set(up, [...(out.get(up) ?? []), b]);
    }
    for (const list of out.values()) list.sort(byOrder);
    return out;
  }, [visible, showCut, index]);
  const beats = children.get(level) ?? NO_BEATS;
  const cutCount = useMemo(() => visible.filter((b) => b.status === 'cut' && parentOf(b, index) === level).length, [visible, index, level]);

  const acts = useMemo(() => {
    if (level) return NONE;
    const used = new Set(beats.map((b) => actOf(b, index)));
    const seen = new Set(visibleActs.map((a) => a.id));
    return (index.byType.acts ?? []).filter((a) => used.has(a.id) || (a.status !== 'cut' && seen.has(a.id))).sort(byOrder).map((a) => a.id);
  }, [level, beats, index, visibleActs]);

  /** Which level every beat is drawn on. */
  const places = useMemo(() => new Map([...children].flatMap(([up, list]) => list.map((b) => [b.id, up] as const))), [children]);

  const { lines, away } = useMemo(() => {
    const all = beats.flatMap(linesOf).filter((l) => places.has(l.to));
    return { lines: all.filter((l) => places.get(l.to) === level), away: all.filter((l) => places.get(l.to) !== level) };
  }, [beats, places, level]);

  const boxes = useMemo<BeatBox[]>(() => beats.map((b) => {
    const size = sizes[b.id] ?? estimateSize(weightOf(b), Array.isArray(b.images) && b.images.length > 0);
    return { id: b.id, act: banded ? actOf(b, index) : '', order: asNumber(b.order), pos: readPos(b.pos), w: size.w, h: size.h };
  }), [beats, sizes, banded, index]);

  // Laying out is the expensive part: only when something that matters for it has changed.
  const plan = JSON.stringify([boxes, lines.map((l) => [l.from, l.to]), acts]);
  const layout = useMemo<FlowLayout>(
    () => layoutFlow(boxes, lines.map((l) => ({ source: l.from, target: l.to })), acts),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [plan],
  );

  // Lines to a beat on another level end in a short stub with its name, clear of the cards.
  const stubs = useMemo<Stub[]>(() => {
    const taken = boxes.map((b) => ({ ...layout.at.get(b.id)!, w: b.w, h: b.h }));
    const out = new Map<string, Stub>();
    for (const l of away) {
      const id = awayId(l);
      const box = boxes.find((b) => b.id === l.from);
      if (!box || out.has(id)) continue;
      const at = layout.at.get(box.id)!;
      const w = sizes[id]?.w ?? Math.min(16, 3 + asString(index.byId.get(l.to)?.name).length * 0.5);
      const h = sizes[id]?.h ?? 2;
      const spot = settle({ x: at.x + box.w + RANK_GAP, y: at.y + (box.h - h) / 2, w, h }, taken);
      taken.push(spot);
      out.set(id, { id, from: l.from, to: l.to, ...spot });
    }
    return [...out.values()];
  }, [away, boxes, layout, sizes, index]);

  // ── selection ──
  const picks = useMemo(() => selected.filter((id) => beats.some((b) => b.id === id)), [selected, beats]);
  const linePicks = useMemo(() => selectedLines.filter((id) => lines.some((l) => l.id === id) || away.some((l) => l.id === id)), [selectedLines, lines, away]);
  const solo = picks.length === 1 ? beats.find((b) => b.id === picks[0]) : undefined;
  const soloLine = !picks.length && linePicks.length === 1 ? linePicks[0] : undefined;

  const select = useCallback((id: string | null) => { setSelected(id ? [id] : NONE); setSelectedLines(NONE); }, []);
  const show = useCallback((id: string) => { select(id); setReveal({ id, centre: false }); }, [select]);
  useEffect(() => { if (route.sel && index.byId.get(route.sel)?.type === 'beats') show(route.sel); }, [route.sel]);   // eslint-disable-line react-hooks/exhaustive-deps
  useEscape(picks.length > 0 || linePicks.length > 0, () => select(null));

  // ── highlighting ──
  const trace = traceId && index.byId.has(traceId) ? traceId : null;
  const branchPick = !activeBranch && picked && index.byId.has(picked) ? picked : null;
  const { lit, found, hits } = useMemo(() => {
    // A beat counts as a match when a moment inside it matches.
    const family = (b: Entity, seen = new Set<string>()): Entity[] => {
      if (seen.has(b.id)) return [];
      seen.add(b.id);
      return [b, ...(children.get(b.id) ?? NO_BEATS).flatMap((c) => family(c, seen))];
    };
    const query = search.trim();
    const wantedStatus = Array.isArray(status) ? status : NONE;
    const looking = !!query || !!trace || wantedStatus.length > 0;
    if (!looking && !branchPick) return { lit: null, found: undefined, hits: NO_BEATS };
    const matches = beats.filter((b) => {
      const all = family(b);
      return (!query || all.some((x) => matchesText(x, query)))
        && (!trace || all.some((x) => usesEntry(x.id, trace, index)))
        && (!wantedStatus.length || wantedStatus.includes(asString(b.status) || 'seed'));
    });
    const inPick = branchPick ? matches.filter((b) => inBranch(b, branchPick, index)) : matches;
    return { lit: new Set(inPick.map((b) => b.id)), found: looking ? { hits: matches.length, of: beats.length } : undefined, hits: matches };
  }, [children, beats, search, status, trace, branchPick, index]);

  const path = useMemo(() => {
    if (!solo) return null;
    const { up, down } = tracePath(solo.id, lines);
    return up.size + down.size > 2 ? { up, down } : null;
  }, [solo, lines]);

  // ── the act or beat in focus ──
  const focus = useViewFocus();
  const { position: told } = useStoryModel();
  const outside = (id: string) => focus.level(id) === 'out';

  // ── what React Flow draws ──
  /** The strongest reason to step back wins. */
  const dimOf = (id: string, to = id): Dim | undefined => (lit && !lit.has(id) ? 'hard'
    : outside(id) && outside(to) ? 'focus'
      : path && !path.up.has(id) && !path.down.has(id) ? 'soft' : undefined);
  const nodes = useStable<FlowNode>([...beats.map((b): BeatNodeType => {
    const size = sizes[b.id];
    const dim = dimOf(b.id);
    return {
      id: b.id,
      type: 'beat',
      position: moves.get(b.id) ?? toPx(layout.at.get(b.id) ?? { x: 0, y: 0 }, rem),
      selected: picks.includes(b.id),
      ariaLabel: asString(b.name),
      ...(size ? { measured: size.px } : {}),
      data: { id: b.id, weight: weightOf(b), moments: children.get(b.id)?.length ?? 0, ...(dim ? { dim } : {}) },
    };
  }), ...stubs.map((s): AwayNodeType => {
    const size = sizes[s.id];
    // Follows its beat while that is dragged.
    const held = moves.get(s.from);
    const was = layout.at.get(s.from)!;
    const at = toPx(held ? { x: s.x - was.x, y: s.y - was.y } : s, rem);
    const dim = dimOf(s.from, s.to);
    return {
      id: s.id,
      type: 'away',
      position: held ? { x: at.x + held.x, y: at.y + held.y } : { x: at.x, y: at.y },
      selectable: false, draggable: false, connectable: false, focusable: false,
      ...(size ? { measured: size.px } : {}),
      data: { to: s.to, ...(dim ? { dim } : {}) },
    };
  })]);

  const byId = index.byId;
  const edges = useStable<FlowLineType>([...lines, ...away].map((line) => {
    const leaves = places.get(line.to) !== level;
    const { hue } = LINE_LOOK[line.kind];
    const isPicked = linePicks.includes(line.id);
    const onPath = !path || (leaves && (path.up.has(line.from) || path.down.has(line.from))) || (path.up.has(line.from) && path.up.has(line.to)) || (path.down.has(line.from) && path.down.has(line.to));
    const a = byId.get(line.from);
    const b = byId.get(line.to);
    const dim = lit && !(lit.has(line.from) && (leaves || lit.has(line.to))) ? 'hard' as const
      : outside(line.from) && outside(line.to) ? 'focus' as const
      : !onPath || (a && b && differentBranches(a, b, index)) ? 'soft' as const : undefined;
    return {
      id: line.id, type: 'line', source: line.from, target: leaves ? awayId(line) : line.to, selected: isPicked,
      ariaLabel: `${asString(a?.name)} to ${asString(b?.name)}`,
      markerEnd: { ...ARROW, color: isPicked ? 'var(--accent)' : hue ? `var(--${hue}-ink)` : line.kind === 'causes' ? 'var(--ink-2)' : ARROW.color },
      data: { line, ...(dim ? { dim } : {}), ...(soloLine === line.id ? { solo: true } : {}), ...(leaves ? { away: true } : {}) },
    };
  }));

  // ── the current state, for handlers that must not change identity ──
  const live = useRef({ layout, boxes, beats, lines, away, acts, children, places, rem, level, banded, index, activeBranch, picks, linePicks, reading });
  live.current = { layout, boxes, beats, lines, away, acts, children, places, rem, level, banded, index, activeBranch, picks, linePicks, reading };
  const canvas = useRef<ReactFlowInstance<FlowNode, FlowLineType> | null>(null);
  const frame = useRef<HTMLDivElement>(null);

  // ── moving beats ──
  const moving = useRef<Map<string, Point>>(new Map());
  const dragging = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  /**
   * Beats of these acts that have only been placed automatically. Once one beat of an act is put
   * somewhere by hand, the others are saved where they are too, so that they stay there.
   */
  const pins = (actIds: Set<string>, except?: ReadonlyMap<string, unknown>): { id: string; pos: Point }[] => {
    const { layout: l, boxes: all } = live.current;
    return all.filter((b) => !b.pos && actIds.has(b.act) && !except?.has(b.id)).map((b) => {
      const p = l.at.get(b.id)!;
      return { id: b.id, pos: { x: round(p.x - shiftOf(l, b.act)), y: round(p.y) } };
    });
  };
  const savePins = (list: { id: string; pos: Point }[]) => {
    for (const { id, pos } of list) if (!readPos(useBadger.getState().entities[id]?.pos)) save(id, { pos });
  };

  /** Order number for something dropped at this x: right after the beat to its left. */
  const orderAt = (act: string, x: number, except?: ReadonlyMap<string, unknown>): number | undefined => {
    const { layout: l, boxes: all, beats: list } = live.current;
    const near = all.filter((b) => b.act === act && !except?.has(b.id)).map((b) => ({ id: b.id, x: l.at.get(b.id)!.x + b.w / 2 })).sort((a, b) => a.x - b.x);
    const siblings = near.map((n) => list.find((b) => b.id === n.id)!);
    const before = near.filter((n) => n.x <= x).pop();
    return before ? orderAfter(siblings.find((b) => b.id === before.id), siblings) : orderAtEdge(siblings, 'start');
  };

  const commitMoves = useCallback(() => {
    clearTimeout(settleTimer.current);
    const moved = moving.current;
    moving.current = new Map();
    setMoves(NO_MOVES);
    const { layout: l, boxes: all, rem: px, banded: bands } = live.current;
    const touched = new Set<string>();
    const writes: { id: string; patch: Record<string, unknown> }[] = [];
    for (const [id, at] of moved) {
      const box = all.find((b) => b.id === id);
      const was = l.at.get(id);
      if (!box || !was) continue;
      const p = toRem(at, px);
      if (Math.abs(p.x - was.x) < 0.05 && Math.abs(p.y - was.y) < 0.05) continue;
      const centre = p.x + box.w / 2;
      const act = (bands ? bandAt(l, centre, box.act)?.act : undefined) ?? box.act;
      touched.add(box.act).add(act);
      const patch: Record<string, unknown> = { pos: { x: round(p.x - shiftOf(l, act)), y: p.y } };
      if (act !== box.act) {
        patch.act = act || null;
        const order = orderAt(act, centre, moved);
        if (order !== undefined) patch.order = order;
      }
      writes.push({ id, patch });
    }
    if (!writes.length) return;
    savePins(pins(touched, moved));
    for (const w of writes) save(w.id, w.patch);
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => { if (moving.current.size) commitMoves(); }, [commitMoves]);

  const onNodesChange = useCallback((changes: NodeChange<FlowNode>[]) => {
    const picksChanged: { id: string; selected: boolean }[] = [];
    const measured: Record<string, Size> = {};
    let moved = false;
    let held = false;
    for (const c of changes) {
      if (c.type === 'select') picksChanged.push(c);
      else if (c.type === 'dimensions' && c.dimensions && c.dimensions.width > 0) {
        const px = remPx();
        // Rounded up to half a rem so that tiny text reflows do not nudge the layout.
        measured[c.id] = { px: c.dimensions, w: Math.ceil((c.dimensions.width / px) * 2) / 2, h: Math.ceil((c.dimensions.height / px) * 2) / 2 };
      } else if (c.type === 'position' && c.position) {
        moving.current.set(c.id, c.position);
        moved = true;
        held ||= c.dragging === true;
      }
    }
    if (picksChanged.length) setSelected((prev) => applySelect(prev, picksChanged));
    if (Object.keys(measured).length) setSizes((prev) => ({ ...prev, ...measured }));
    if (!moved) return;
    setMoves(new Map(moving.current));
    if (held) dragging.current = true;
    else if (dragging.current) { dragging.current = false; commitMoves(); }
    else {
      // Arrow keys: save once the nudging stops.
      clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(commitMoves, 500);
    }
  }, [commitMoves]);

  const onEdgesChange = useCallback((changes: EdgeChange<FlowLineType>[]) => {
    const picksChanged = changes.filter((c) => c.type === 'select');
    if (picksChanged.length) setSelectedLines((prev) => applySelect(prev, picksChanged));
  }, []);

  // ── adding ──
  const presetFor = (act: string, extra: Preset, from?: Entity, parentId = live.current.level): Preset => {
    const { index: ix, activeBranch: branch } = live.current;
    const parent = parentId ? ix.byId.get(parentId) : undefined;
    const inAct = parent ? actOf(parent, ix) : act;
    const branches = branch ? [branch] : asStrings((from ?? parent)?.branches);
    return { weight: 'major', ...(parent ? { parent: parent.id } : {}), ...(inAct ? { act: inAct } : {}), ...(branches.length ? { branches } : {}), ...extra };
  };
  const numbered = (order: number | undefined): Preset => (order === undefined ? {} : { order });
  const inSameAct = (id: string): Entity[] => {
    const { boxes: all, beats: list } = live.current;
    const act = all.find((b) => b.id === id)?.act;
    return list.filter((b) => all.find((x) => x.id === b.id)?.act === act);
  };

  /** New beat at a spot on the screen, joined to `from` when it was pulled out of a beat's handle. */
  const createAt = useCallback(async (screen: Point, from?: { id: string; side: 'source' | 'target' }) => {
    const flow = canvas.current;
    if (!flow) return;
    const { layout: l, boxes: all, rem: px, banded: bands, beats: list } = live.current;
    const p = toRem(flow.screenToFlowPosition(screen), px);
    const size = estimateSize('major');
    const x = !from ? p.x - size.w / 2 : from.side === 'source' ? p.x : p.x - size.w;
    const spot = settle({ x, y: p.y - size.h / 2, ...size }, all.map((b) => ({ ...l.at.get(b.id)!, w: b.w, h: b.h })));
    const act = bands ? bandAt(l, p.x)?.act ?? '' : '';
    const source = from && list.find((b) => b.id === from.id);
    const follows = source && from.side === 'source' && all.find((b) => b.id === source.id)?.act === act;
    const order = follows ? orderAfter(source, inSameAct(source.id)) : orderAt(act, spot.x + size.w / 2);
    const hold = pins(new Set([act]));
    const made = await makeBeat(presetFor(act, { ...numbered(order), pos: { x: round(spot.x - shiftOf(l, act)), y: round(spot.y) } }, source));
    if (!made) return;
    savePins(hold);
    if (from) { if (from.side === 'source') connect(from.id, made.id); else connect(made.id, from.id); }
    show(made.id);
  }, [show]);   // eslint-disable-line react-hooks/exhaustive-deps

  const actions = useMemo<FlowActions>(() => {
    const enter = (id: string, pick?: string) => {
      const { query, sel } = getRoute();
      const { in: _was, ...rest } = query;
      navigate('flow', undefined, { ...rest, ...(id ? { in: id } : {}), ...(sel ? { sel } : {}) });
      select(pick ?? null);
      setReveal(pick ? { id: pick, centre: false } : null);
    };
    return {
      enter,
      goTo: (id) => {
        const place = live.current.places.get(id);
        if (place === undefined) showEntry(id);   // cut, or not in this branch: its list page has those too
        else if (place === live.current.level) show(id);
        else enter(place, id);
      },
      addAfter: async (id) => {
        const { index: ix, boxes: all } = live.current;
        const source = ix.byId.get(id);
        const act = all.find((b) => b.id === id)?.act ?? '';
        const made = await makeBeat(presetFor(act, numbered(orderAfter(source, inSameAct(id))), source));
        if (made) { connect(id, made.id); show(made.id); }
      },
      addInside: async (id) => {
        const { index: ix, children: kids } = live.current;
        const made = await makeBeat(presetFor('', numbered(orderAtEdge(kids.get(id) ?? NO_BEATS, 'end')), ix.byId.get(id), id));
        if (made) enter(id, made.id);
      },
      addToAct: async (act) => {
        const { boxes: all, beats: list, index: ix, level: here } = live.current;
        const siblings = list.filter((b) => all.find((x) => x.id === b.id)?.act === act);
        const first = !here && !(ix.byType.beats ?? NO_BEATS).length;
        const made = await makeBeat(presetFor(act, { ...numbered(orderAtEdge(siblings, 'end')), ...(first ? { weight: 'core' } : {}) }));
        if (made) show(made.id);
      },
      addAct: () => { void quickCreate('acts', numbered(orderAtEdge(live.current.index.byType.acts ?? NO_BEATS, 'end'))); },
      insert: async (line, gap) => {
        const { index: ix, layout: l, boxes: all } = live.current;
        const source = ix.byId.get(line.from);
        const a = all.find((b) => b.id === line.from);
        const b = all.find((x) => x.id === line.to);
        if (!source || !a || !b) return;
        const size = estimateSize(gap ? 'gap' : 'major');
        const extra: Preset = {
          ...numbered(orderAfter(source, inSameAct(line.from))),
          weight: gap ? 'gap' : 'major', next: [{ to: line.to, kind: 'then' }], ...(gap ? { name: 'Gap' } : {}),
        };
        // In an act arranged by hand, make room: everything from the target onwards moves right.
        const pushes: { id: string; pos: Point }[] = [];
        const shift = shiftOf(l, a.act);
        if (l.bands.find((x) => x.act === a.act)?.placed) {
          const pa = l.at.get(a.id)!;
          const pb = l.at.get(b.id)!;
          const ahead = pb.x > pa.x;
          let x = ahead ? pa.x + a.w + RANK_GAP : (pa.x + a.w + pb.x) / 2 - size.w / 2;
          const y = (pa.y + a.h / 2 + pb.y + b.h / 2) / 2 - size.h / 2;
          let need = 0;
          if (ahead && a.act === b.act) {
            need = Math.max(0, x + size.w + RANK_GAP - pb.x);
            if (!need) x = (pa.x + a.w + pb.x) / 2 - size.w / 2;
          }
          const inAct = all.filter((o) => o.act === a.act);
          const rects = inAct.map((o) => {
            const p = l.at.get(o.id)!;
            const push = need > 0 && o.id !== a.id && p.x >= pb.x - 0.5;
            if (push) pushes.push({ id: o.id, pos: { x: round(p.x + need - shift), y: round(p.y) } });
            return { x: push ? p.x + need : p.x, y: p.y, w: o.w, h: o.h };
          });
          const spot = settle({ x, y, ...size }, rects);
          extra.pos = { x: round(spot.x - shift), y: round(spot.y) };
        }
        const made = await makeBeat(presetFor(a.act, extra, source));
        if (!made) return;
        for (const p of pushes) save(p.id, { pos: p.pos });
        rerouteThrough(line, made.id);
        show(made.id);
      },
      reverse: (line) => { reverseLine(line); setSelected(NONE); setSelectedLines([lineId(line.to, line.from)]); },
      remove: (ids) => { void deleteBeats(ids).then((done) => { if (done) select(null); }); },
    };
  }, [select, show]);   // eslint-disable-line react-hooks/exhaustive-deps

  // A new focus: go to its first beat, on the level it is on. The rest is where she left it.
  useFocusChange('flow', (now, kind, arrived) => {
    const { beats: here, places: at, index: ix } = live.current;
    // Sent here to look at one beat: that comes first.
    if (arrived && route.sel && ix.byId.get(route.sel)?.type === 'beats') return false;
    const first = (ids: string[]) => ids.sort((a, b) => (told.get(a) ?? Infinity) - (told.get(b) ?? Infinity))[0] as string | undefined;
    const ids = here.map((b) => b.id);
    const found = first(ids.filter((id) => now.beats.has(id))) ?? first(ids.filter((id) => now.level(id) !== 'out'));
    if (found) { setReveal({ id: found, centre: false, focus: kind }); return true; }
    const elsewhere = first([...now.beats].filter((id) => at.has(id)));
    if (arrived || !elsewhere) return false;
    actions.enter(at.get(elsewhere) ?? '');
    setReveal({ id: elsewhere, centre: false, focus: kind });
    return true;
  });

  const addSomewhere = () => {
    const act = solo && banded ? actOf(solo, index) : [...layout.bands].reverse().find((b) => b.count)?.act ?? acts[0] ?? '';
    actions.addToAct(act);
  };

  const tidy = async () => {
    if (!(await confirm({ title: 'Tidy up the canvas?', message: 'Beats are arranged automatically. Where you placed them by hand is lost.', confirmLabel: 'Tidy up' }))) return;
    const { boxes: all, lines: ls, acts: as } = live.current;
    const fresh = layoutFlow(all, ls.map((l) => ({ source: l.from, target: l.to })), as, true);
    const before: { id: string; pos: Point | null }[] = [];
    for (const b of all) {
      const p = fresh.at.get(b.id)!;
      const pos = { x: round(p.x), y: round(p.y) };
      if (b.pos && b.pos.x === pos.x && b.pos.y === pos.y) continue;
      before.push({ id: b.id, pos: b.pos ?? null });
      save(b.id, { pos });
    }
    setTurn((n) => n + 1);
    if (before.length) toast('Canvas tidied', { icon: 'LayoutGrid', duration: 8000, action: { label: 'Undo', run: () => { for (const { id, pos } of before) save(id, { pos }); } } });
  };

  // ── drawing lines ──
  const pulledFrom = useRef<Point>({ x: 0, y: 0 });
  const onConnectEnd = useCallback<OnConnectEnd>((event, state) => {
    setConnecting(false);
    const from = state.fromHandle;
    if (state.isValid || !from) return;   // onConnect has dealt with it
    const at = clientPoint(event);
    const under = document.elementFromPoint(at.x, at.y);
    const card = under?.closest<HTMLElement>('.react-flow__node')?.dataset.id;
    if (card) {
      if (card === from.nodeId) return;
      if (from.type === 'source') connect(from.nodeId, card); else connect(card, from.nodeId);
    } else if (under?.closest('.react-flow__pane') && Math.hypot(at.x - pulledFrom.current.x, at.y - pulledFrom.current.y) > 2 * remPx()) {
      void createAt(at, { id: from.nodeId, side: from.type });
    }
  }, [createAt]);

  // ── bring a beat into view once it is on the canvas ──
  // Reading a beat puts a toolbar over it and a dock under the canvas: the beat moves to where both leave it in sight.
  // KeepInView, inside the canvas, keeps it above the dock when the dock changes height afterwards.
  const soloId = solo?.id;
  useEffect(() => { if (reading && soloId) setReveal((r) => (r?.id === soloId ? r : { id: soloId, centre: false })); }, [reading, soloId]);
  useEffect(() => {
    if (!reveal || readyLevel !== level) return;   // the camera has not been placed yet
    const box = boxes.find((b) => b.id === reveal.id);
    const at = layout.at.get(reveal.id);
    if (!box || !at || !sizes[reveal.id]) return;
    // The wait keeps the canvas still between the two clicks of a double-click.
    const timer = setTimeout(() => {
      setReveal(null);
      const flow = canvas.current;
      const area = frame.current?.getBoundingClientRect();
      if (!flow || !area || dragging.current) return;
      const { x, y, zoom } = flow.getViewport();
      const left = at.x * rem * zoom + x;
      const top = at.y * rem * zoom + y;
      if (reveal.centre) {
        void flow.setCenter((at.x + box.w / 2) * rem, (at.y + box.h / 2) * rem, { zoom: Math.max(zoom, 0.75), duration: 250 });
        return;
      }
      const w = box.w * rem * zoom;
      const h = box.h * rem * zoom;
      if (reveal.focus) {
        const low = area.height - BELOW * rem;
        const seen = left >= rem && left + w <= area.width - rem && top >= ABOVE * rem && top + h <= low;
        if (reveal.focus === 'beat' && seen) return;
        // An act runs on to the right of its first beat, so that one goes to the left.
        const start = Math.max(rem, (area.width - w) / 2);
        const goX = (reveal.focus === 'act' ? Math.min(3 * rem, start) : start) - left;
        // The act's name stands above its band; keep it in sight when the beat still fits below.
        const toName = 4.5 * rem - (layout.top * rem * zoom + y);
        const goY = banded && toName > 0 && top + toName + h <= low ? toName : nudge(top, h, ABOVE * rem, low);
        void flow.setViewport({ x: x + goX, y: y + goY, zoom }, { duration: 250 });
        return;
      }
      // Move only as far as needed for the card, the toolbar above it and the zoom buttons below.
      const side = Math.min(Math.max(1, (TOOLS_WIDTH - box.w * zoom) / 2 + 0.5) * rem, Math.max(rem, (area.width - w) / 2));
      const dx = nudge(left, w, side, area.width - side);
      const dy = nudge(top, h, ABOVE * rem, area.height - BELOW * rem);
      if (dx || dy) void flow.setViewport({ x: x + dx, y: y + dy, zoom }, { duration: 250 });
    }, 320);
    return () => clearTimeout(timer);
  }, [reveal, readyLevel, level, banded, boxes, layout, sizes, rem]);

  const nextHit = useRef(-1);
  const goToNextHit = () => {
    const inOrder = [...hits].sort((a, b) => (layout.at.get(a.id)?.x ?? 0) - (layout.at.get(b.id)?.x ?? 0));
    if (!search.trim() || !inOrder.length) return;
    nextHit.current = (nextHit.current + 1) % inOrder.length;
    setReveal({ id: inOrder[nextHit.current].id, centre: true });
  };

  // ── keyboard ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || document.querySelector('.ui-overlay')) return;
      const el = e.target instanceof Element ? e.target : null;
      if (el?.closest('input, textarea, select, [contenteditable="true"], [role="textbox"], .drawer, .cv-dock, .ui-popover')) return;
      if (el && el !== document.body && !frame.current?.contains(el)) return;
      const { picks: ids, linePicks: lineIds } = live.current;
      const ls = [...live.current.lines, ...live.current.away];
      if (e.key === 'Delete' || e.key === 'Backspace') {
        if (ids.length) { e.preventDefault(); actions.remove(ids); }
        else if (lineIds.length) { e.preventDefault(); for (const l of ls.filter((x) => lineIds.includes(x.id)).reverse()) removeLine(l); setSelectedLines(NONE); }
      } else if (e.key === 'Enter' && ids.length === 1 && !el?.closest('button, a')) { e.preventDefault(); setReading(true); }   // the beat is read under the canvas
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, setReading]);

  // A second click on the beat that is open under the canvas closes it. It waits a moment, so that a double click,
  // which opens a beat, is left alone.
  const again = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(again.current), []);

  // ── branches in play ──
  const branches = useMemo(() => {
    if (activeBranch) return [];
    const count = new Map<string, number>();
    for (const b of beats) for (const id of new Set(asStrings(b.branches))) count.set(id, (count.get(id) ?? 0) + 1);
    return (index.byType.branches ?? []).filter((b) => count.has(b.id)).map((branch) => ({ branch, count: count.get(branch.id)! }));
  }, [activeBranch, beats, index]);

  // Bands that dragged beats would move into if dropped now.
  const targets = !banded || !moves.size ? '' : [...new Set([...moves].flatMap(([id, at]) => {
    const box = boxes.find((b) => b.id === id);
    const act = box && bandAt(layout, at.x / rem + box.w / 2, box.act)?.act;
    return box && act !== undefined && act !== box.act ? [act || '-'] : [];
  }))].join(' ');

  // Everything that leads to the selected beat or on from it, on any level.
  const threads = useMemo(() => (soloId ? [...children.values()].flat().flatMap(linesOf).filter((l) => (l.from === soloId || l.to === soloId) && places.has(l.to)) : []), [soloId, children, places]);

  const crumbs = level ? trail(level, index) : [];
  const anyBeats = (index.byType.beats ?? []).length > 0;
  const hasActs = (index.byType.acts ?? []).length > 0;
  const emptyTitle = cutCount ? 'Every beat here is cut' : level ? 'No moments inside yet' : anyBeats ? 'No beats in this branch yet' : 'No beats yet';

  return (
    <FlowActionsProvider value={actions}>
      <div className="view flow">
        <ViewHeader title="Flow canvas" icon="Workflow" hue="lavender" actions={beats.length ? <Button variant="primary" icon="Plus" onClick={addSomewhere}>{level ? 'New moment' : 'New beat'}</Button> : undefined}>
          {(level || beats.length > 0) && (
            <Toolbar className="flow-bar">
              {level && (
                <nav className="row wrap gap-1 flow-crumbs" aria-label="Where you are">
                  <Button size="sm" variant="ghost" icon="ArrowLeft" onClick={() => actions.enter('', crumbs[0]?.id)}>Whole story</Button>
                  {crumbs.map((c, i) => (
                    <span key={c.id} className="row gap-1">
                      <Icon name="ChevronRight" size="sm" />
                      {i < crumbs.length - 1
                        ? <Button size="sm" variant="ghost" onClick={() => actions.enter(c.id, crumbs[i + 1].id)}>{asString(c.name) || c.id}</Button>
                        : <span className="strong">{asString(c.name) || c.id}</span>}
                    </span>
                  ))}
                </nav>
              )}
              {level && beats.length > 0 && <span className="flow-tools-rule" />}
              {beats.length > 0 && (
                <>
                  <Finder
                    search={search} onSearch={(t) => { nextHit.current = -1; setSearch(t); }} onNext={goToNextHit} found={found}
                    trace={trace} onTrace={setTrace} status={Array.isArray(status) ? status : NONE} onStatus={setStatus}
                    cutCount={cutCount} showCut={showCut} onShowCut={setShowCut}
                    onClear={() => { setSearch(''); setTrace(null); setStatus(NONE); }}
                  />
                  {branches.length > 0 && <><span className="flow-tools-rule" /><BranchPicker branches={branches} active={branchPick} onPick={setPicked} /></>}
                  <span className="spacer" />
                  <Button size="sm" variant="ghost" icon="LayoutGrid" onClick={() => { void tidy(); }}>Tidy up</Button>
                </>
              )}
            </Toolbar>
          )}
        </ViewHeader>
        <div className="cv-stage">
          <div className="cv-stage-main">
            {beats.length === 0 ? (
              <div className="flow-empty">
                <EmptyState
                  icon="Route" hue="lavender" title={emptyTitle}
                  actions={(
                    <>
                      <Button variant="primary" icon="Plus" onClick={() => actions.addToAct(acts[0] ?? '')}>{level ? 'Add a moment' : anyBeats ? 'Add a beat' : 'Add the first beat'}</Button>
                      {!level && !hasActs && <Button icon="Plus" onClick={actions.addAct}>Add an act</Button>}
                      {cutCount > 0 && <Button icon="Eye" onClick={() => setShowCut(true)}>Show cut</Button>}
                    </>
                  )}
                />
              </div>
            ) : (
              <div ref={frame} className={cx('view-canvas flow-canvas', readyLevel !== level && 'is-settling', connecting && 'is-connecting')}>
                <BadgerCanvas<FlowNode, FlowLineType>
                  key={`${route.slug}/${level}`}
                  ownCamera
                  minZoom={MIN_ZOOM}
                  nodes={nodes}
                  edges={edges}
                  nodeTypes={NODE_TYPES}
                  edgeTypes={EDGE_TYPES}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onInit={(flow) => { canvas.current = flow; }}
                  openOnClick={false}
                  onNodeClick={(e, node) => {
                    window.clearTimeout(again.current);
                    // What was selected before this click: the canvas has not been drawn again yet.
                    const { picks: was, reading: open } = live.current;
                    if (node.type === 'beat' && open && was.length === 1 && was[0] === node.id && !e.shiftKey && !e.ctrlKey && !e.metaKey) again.current = window.setTimeout(() => select(null), DOUBLE_CLICK);
                  }}
                  onNodeDoubleClick={(_e, node) => { window.clearTimeout(again.current); if (node.type === 'beat') setReading(true); }}
                  onDoubleClick={(e) => { if (e.target instanceof Element && e.target.classList.contains('react-flow__pane')) void createAt({ x: e.clientX, y: e.clientY }); }}
                  nodesConnectable
                  connectOnClick={false}
                  isValidConnection={(c) => c.source !== c.target}
                  onConnect={(c) => connect(c.source, c.target)}
                  onConnectStart={(e) => { pulledFrom.current = clientPoint(e); setConnecting(true); }}
                  onConnectEnd={onConnectEnd}
                  selectNodesOnDrag={false}
                  nodeDragThreshold={4}
                  paneClickDistance={4}
                  zoomOnDoubleClick={false}
                  minimap
                >
                  {banded && acts.length > 0 && <Bands layout={layout} rem={rem} targets={targets} />}
                  {solo && !moves.size && !connecting && <BeatToolbar beat={solo} reading={reading} onRead={() => setReading(true)} />}
                  <Camera level={level} layout={layout} boxes={boxes} stubs={stubs} banded={banded && acts.length > 0} rem={rem} turn={turn} onReady={() => setReadyLevel(level)} />
                  {banded && !hasActs && <Panel position="top-right" className="flow-panel"><Button icon="Plus" onClick={actions.addAct}>Add an act</Button></Panel>}
                  <KeepInView id={reading ? soloId : undefined} above={ABOVE} below={BELOW} />
                </BadgerCanvas>
              </div>
            )}
          </div>
          <Dock open={reading && !!solo} label="Selected beat">
            {solo && <BeatReader beat={solo} lines={threads} moments={children.get(solo.id) ?? NO_BEATS} onClose={() => setReading(false)} />}
          </Dock>
        </div>
      </div>
    </FlowActionsProvider>
  );
}
