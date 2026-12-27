// Every entry at once, in a region per collection. All lines are one quiet path; the entry under the
// pointer (or the one clicked) gets its own lines drawn on top. Nothing re-renders but what lights up.

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Panel, useStore, ViewportPortal } from '@xyflow/react';
import type { Edge, Node, NodeProps } from '@xyflow/react';
import { create } from 'zustand';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { Dock, DockHead } from '../../canvas/Dock.tsx';
import { BadgerCanvas, KeepInView, toPx, useRemPx } from '../../canvas/index.ts';
import { ChangeChip, EntityActions, EntityChip, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { focusCut, useFocusLevel, useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import type { StoryFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { useEscape } from '../../lib/overlay.ts';
import { openEntity } from '../../lib/router.ts';
import { useEntity } from '../../lib/store.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { FocusSplit } from '../../shell/FocusControl.tsx';
import { Badge, Button, Icon, IconButton } from '../../ui/index.ts';
import { arrangeAll, DOT_H, DOT_W } from './arrange.ts';
import type { Box, Region } from './arrange.ts';
import { useMeasured } from './canvasTools.tsx';
import { FocusPanel } from './FocusPanel.tsx';
import { LinkTo } from './LinkTo.tsx';
import { groupByType, otherEnd, pointsTo, tieLabel } from './ties.ts';
import type { Tie, Web } from './ties.ts';

const useLit = create<{ id: string | null; ids: ReadonlySet<string> }>(() => ({ id: null, ids: new Set() }));

function light(id: string | null, web: Web) {
  if (useLit.getState().id === id && !id) return;
  useLit.setState({ id, ids: id ? new Set([id, ...(web.near.get(id) ?? []).map((t) => otherEnd(t, id))]) : new Set() });
}

type DotNodeType = Node<{ id: string; alone: boolean }, 'dot'>;

const DotNode = memo(function DotNode({ data }: NodeProps<DotNodeType>) {
  const entity = useEntity(data.id);
  const flash = useFlash(data.id);
  const faded = useFocusLevel(data.id) === 'out';
  const lit = useLit((s) => (s.id === data.id ? 'is-lit is-centre' : s.ids.has(data.id) ? 'is-lit' : ''));
  const def = entity && COLLECTION_BY_KEY[entity.type];
  const name = asString(entity?.name) || data.id;
  return (
    <button type="button" title={name} data-hue={def?.hue ?? 'slate'} style={{ width: `${DOT_W}rem`, height: `${DOT_H}rem` }}
      className={cx('gr-dot', lit, data.alone && 'is-alone', faded && 'is-unfocused', flash && 'flash', entity?.status === 'cut' && 'is-cut')}>
      <span className="truncate grow ent-name">{name}</span>
      {entity?.status === 'cut' ? <span className="meta">cut</span> : data.alone && <span className="meta">no links</span>}
      <ReviewDot id={data.id} small />
    </button>
  );
});

const nodeTypes = { dot: DotNode };

interface Curve { d: string; id: string }

/** A slightly bowed line between two pills, cut short at the edge of the second one so an arrow head shows. */
function curve(a: Box, b: Box, rem: number, trim: boolean): string {
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  let bx = b.x + b.w / 2;
  let by = b.y + b.h / 2;
  const cx = (ax + bx) / 2 - (by - ay) * 0.1;
  const cy = (ay + by) / 2 + (bx - ax) * 0.1;
  if (trim) {
    const dx = cx - bx;
    const dy = cy - by;
    const k = Math.min(dx ? (b.w / 2 + 0.15) / Math.abs(dx) : Infinity, dy ? (b.h / 2 + 0.15) / Math.abs(dy) : Infinity);
    if (k < 1) { bx += dx * k; by += dy * k; }
  }
  const n = (v: number) => (v * rem).toFixed(1);
  return `M${n(ax)} ${n(ay)}Q${n(cx)} ${n(cy)} ${n(bx)} ${n(by)}`;
}

function LitLines({ web, places, rem }: { web: Web; places: Map<string, Box>; rem: number }) {
  const id = useLit((s) => s.id);
  const lines = useMemo(() => (id ? (web.near.get(id) ?? []).flatMap((tie): (Curve & { hue: string })[] => {
    const other = otherEnd(tie, id);
    const a = places.get(id);
    const b = places.get(other);
    if (!a || !b) return [];
    const hue = COLLECTION_BY_KEY[web.nodes.get(other)?.type ?? 'lore'].hue;
    const out: (Curve & { hue: string })[] = [];
    if (pointsTo(tie, other)) out.push({ id: `${tie.id}>`, d: curve(a, b, rem, true), hue });
    if (pointsTo(tie, id)) out.push({ id: `${tie.id}<`, d: curve(b, a, rem, true), hue });
    return out;
  }) : []), [id, web, places, rem]);
  return (
    <>
      <defs>
        <marker id="gr-tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1 9 5 0 9Z" fill="context-stroke" /></marker>
      </defs>
      {lines.map((l) => <path key={l.id} d={l.d} data-hue={l.hue} className="gr-all-lit" markerEnd="url(#gr-tip)" />)}
    </>
  );
}

/** What each lit line says, close to the entry it leads to. */
function LitWords({ web, places }: { web: Web; places: Map<string, Box> }) {
  const id = useLit((s) => s.id);
  const from = id ? places.get(id) : undefined;
  if (!id || !from) return null;
  return (
    <div className="gr-words">
      {(web.near.get(id) ?? []).map((tie) => {
        const other = otherEnd(tie, id);
        const to = places.get(other);
        if (!to) return null;
        const right = to.x + to.w / 2 >= from.x + from.w / 2;
        // On the near corner of the pill, clear of its name.
        return (
          <span key={tie.id} className="cv-edge-label truncate" data-hue={COLLECTION_BY_KEY[web.nodes.get(other)?.type ?? 'lore'].hue}
            style={{ left: `${right ? to.x : to.x + to.w}rem`, top: `${to.y - 0.25}rem`, transform: `translate(${right ? '-60%' : '-40%'}, -60%)` }}>{tieLabel(tie)}</span>
        );
      })}
    </div>
  );
}

/** Regions and lines, drawn under the pills in canvas coordinates. */
const Ground = memo(function Ground({ regions, places, ties, web, story }: { story: StoryFocus; regions: Region[]; places: Map<string, Box>; ties: Tie[]; web: Web }) {
  const rem = useRemPx();
  // Zoomed far out, the region titles grow so the map stays readable.
  const far = useStore((s) => (s.transform[2] < 0.35 ? 'is-far' : s.transform[2] < 0.65 ? 'is-mid' : ''));
  /** Lines touching what is in focus, and the rest. */
  const [d, rest] = useMemo(() => {
    const draw = (list: Tie[]) => list.map((t) => {
      const a = places.get(t.a);
      const b = places.get(t.b);
      return a && b ? curve(a, b, rem, false) : '';
    }).join('');
    const away = (t: Tie) => story.level(t.a) === 'out' || story.level(t.b) === 'out';
    return [draw(ties.filter((t) => !away(t))), draw(ties.filter(away))];
  }, [ties, places, rem, story]);
  return (
    <ViewportPortal>
      <div className={cx('gr-ground', far)}>
        {regions.map((r) => {
          const def = COLLECTION_BY_KEY[r.type];
          return (
            <section key={r.key} className="gr-region" data-hue={def.hue} style={{ left: `${r.x}rem`, top: `${r.y}rem`, width: `${r.w}rem`, height: `${r.h}rem` }}>
              <header className="gr-region-head"><Icon name={def.icon} size="md" /><span className="title">{def.plural}</span><Badge hue={def.hue}>{r.count}</Badge></header>
              {r.acts.map((a) => <span key={a.key} className="gr-region-act label" style={{ left: `${a.x}rem`, top: `${a.y}rem` }}>{a.name}</span>)}
            </section>
          );
        })}
        <svg className="gr-all" width="1" height="1" aria-hidden>
          {rest && <path d={rest} className="gr-all-quiet is-away" />}
          <path d={d} className="gr-all-quiet" />
          <LitLines web={web} places={places} rem={rem} />
        </svg>
      </div>
      <LitWords web={web} places={places} />
    </ViewportPortal>
  );
});

export interface StoryTabProps {
  web: Web;
  index: BadgerIndex;
  rank: Map<string, number>;
  hideTypes: string[];
  picked: string | null;
  onPick: (id: string | null) => void;
  onCentre: (id: string) => void;
}

export function StoryTab({ web, index, rank, hideTypes, picked, onPick, onCentre }: StoryTabProps) {
  const rem = useRemPx();
  const story = useStoryFocus();
  const view = useViewFocus();
  const list = useMemo(() => [...web.nodes.values()].filter((e) => !hideTypes.includes(e.type)), [web, hideTypes]);
  const { places, regions } = useMemo(() => arrangeAll(list, index, rank, story), [list, index, rank, story]);
  const ties = useMemo(() => web.ties.filter((t) => places.has(t.a) && places.has(t.b)), [web, places]);
  const alone = useMemo(() => list.filter((e) => {
    const touching = [...(index.out.get(e.id) ?? []).map((x) => x.to), ...(index.in.get(e.id) ?? []).map((x) => x.from)];
    return !touching.some((id) => web.nodes.has(id));
  }), [list, index, web]);

  const computed = useMemo<Node[]>(() => {
    const lonely = new Set(alone.map((e) => e.id));
    return list.map((e) => ({ id: e.id, type: 'dot', position: toPx(places.get(e.id) ?? { x: 0, y: 0 }, rem), data: { id: e.id, alone: lonely.has(e.id) } }));
  }, [list, places, alone, rem]);
  const { nodes, onNodesChange } = useMeasured(computed);

  const chosen = picked && places.has(picked) ? picked : null;
  const leave = useRef<number | undefined>(undefined);
  useEffect(() => { light(chosen, web); return () => { window.clearTimeout(leave.current); light(null, web); }; }, [chosen, web]);
  const hasLit = useLit((s) => !!s.id);
  // A name in the dock: an entry that is drawn is chosen on the map. One whose collection is switched off has no pill to choose.
  const follow = useCallback((id: string) => { if (places.has(id)) onPick(id); else showEntry(id); }, [places, onPick]);

  // The dock under the map shows the chosen entry. Asked for, it lists the entries without a connection, and
  // goes back to that list when an entry chosen from it is closed.
  const [wantList, setWantList] = useState(false);
  const listing = wantList && alone.length > 0;
  useEscape(!!chosen || listing, () => { if (chosen) onPick(null); else setWantList(false); });
  const dock = chosen
    ? <FocusPanel id={chosen} web={web} onPick={follow} onClose={() => onPick(null)} onCentre={() => onCentre(chosen)} />
    : listing ? <Unconnected list={alone} rank={rank} story={view} onPick={onPick} onClose={() => setWantList(false)} /> : null;
  const showsList = listing && !chosen;

  const canvas = useMemo(() => (
    <BadgerCanvas<Node, Edge>
      nodes={nodes} edges={NO_EDGES} onNodesChange={onNodesChange} nodeTypes={nodeTypes} minimap fitKey={`${list.length}|${hideTypes.join()}`}
      nodesDraggable={false} elementsSelectable={false} nodesFocusable={false} zoomOnDoubleClick={false}
      // A click on the entry that is open under the map closes it again.
      onNodeClick={(_, n) => onPick(n.id === chosen ? null : n.id)}
      onNodeMouseEnter={(_, n) => { window.clearTimeout(leave.current); light(n.id, web); }}
      onNodeMouseLeave={() => { window.clearTimeout(leave.current); leave.current = window.setTimeout(() => light(chosen, web), 90); }}
      onPaneClick={() => onPick(null)}
    >
      <Ground regions={regions} places={places} ties={ties} web={web} story={view} />
      <KeepInView id={chosen} />
      {alone.length > 0 && (
        <Panel position="top-left">
          <div className="cv-panel">
            <Button size="sm" variant="ghost" aria-pressed={showsList} onClick={() => { setWantList(!showsList); onPick(null); }}>{plural(alone.length, 'entry is', 'entries are')} not connected to anything</Button>
          </div>
        </Panel>
      )}
      {ties.length === 0 && <Panel position="top-center"><div className="cv-panel">No connections to draw</div></Panel>}
    </BadgerCanvas>
  ), [nodes, onNodesChange, list.length, hideTypes, onPick, web, chosen, regions, places, ties, view, alone.length, showsList]);

  return (
    <div className="cv-stage">
      <div className="cv-stage-main"><div className={cx('gr-canvas', hasLit && 'has-lit')}>{canvas}</div></div>
      <Dock open={!!dock} label={chosen ? 'Selected entry' : 'Not connected to anything'}>{dock}</Dock>
    </div>
  );
}

const NO_EDGES: Edge[] = [];

function Gist({ text }: { text: unknown }) {
  const plain = usePlainText(text);
  return plain ? <p className="meta clamp-2">{plain}</p> : null;
}

function Unconnected({ list, rank, story, onPick, onClose }: { list: Parameters<typeof groupByType>[0]; rank: Map<string, number>; story: StoryFocus; onPick: (id: string) => void; onClose: () => void }) {
  const groups = useMemo(() => groupByType(list, rank, story), [list, rank, story]);
  const [closed, setClosed] = useState<string[]>([]);
  return (
    <>
      <DockHead onClose={onClose}><h2 className="title">Not connected to anything</h2><Badge>{list.length}</Badge><span className="spacer" /></DockHead>
      {/* The list is as tall as what is in it, and the dock scrolls: columns inside a fixed height would run off to the side. */}
      <div className="cv-dock-body"><div className="gr-alone-list">
        {groups.map((g) => {
          const def = COLLECTION_BY_KEY[g.type];
          const open = !closed.includes(g.type);
          const cut = focusCut(g.items, story);
          return (
            <section key={g.type} data-hue={def.hue}>
              <button type="button" className="gr-alone-head" aria-expanded={open} onClick={() => setClosed(open ? [...closed, g.type] : closed.filter((x) => x !== g.type))}>
                <Icon name={open ? 'ChevronDown' : 'ChevronRight'} size="sm" /><span className="hue-ink"><Icon name={def.icon} size="sm" /></span>
                <span className="strong">{def.plural}</span><span className="meta">{g.items.length}</span>
              </button>
              {open && g.items.map((e, i) => (
                <Fragment key={e.id}>
                {i === cut && <FocusSplit text={story.rest} />}
                <div className={cx('gr-alone-row', story.level(e.id) === 'out' && 'is-unfocused')}>
                  <div className="row gap-1">
                    <span className="grow row"><EntityChip id={e.id} onClick={() => onPick(e.id)} /><ChangeChip id={e.id} /></span>
                    <EntityActions id={e.id} className="gr-quiet is-over" />
                    <LinkTo from={e.id} trigger={(p) => <Button size="sm" variant="ghost" icon="Link2" {...p}>Link to…</Button>} />
                    <IconButton icon="Maximize2" size="sm" label="Open full view" onClick={() => openEntity(e.id)} />
                  </div>
                  <Gist text={e.summary} />
                </div>
                </Fragment>
              ))}
            </section>
          );
        })}
      </div></div>
    </>
  );
}
