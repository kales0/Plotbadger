// One entry in the middle, everything it touches around it. Clicking a neighbour moves the centre there,
// and the dock under the picture is where the entry in the middle is read.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ConnectionMode, Panel } from '@xyflow/react';
import type { Edge, Node } from '@xyflow/react';
import { Dock } from '../../canvas/Dock.tsx';
import { ARROW, BadgerCanvas, KeepInView, toPx, useRemPx } from '../../canvas/index.ts';
import { EntityChip } from '../../entity/index.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { useEscape } from '../../lib/overlay.ts';
import { usePref } from '../../lib/prefs.ts';
import { cx } from '../../lib/util.ts';
import { Button, Icon, IconButton, Toggle } from '../../ui/index.ts';
import type { Anchor } from '../../ui/index.ts';
import { arrangeAround } from './arrange.ts';
import { pointAnchor, useMeasured } from './canvasTools.tsx';
import { FocusPanel } from './FocusPanel.tsx';
import { LinkTo } from './LinkTo.tsx';
import { edgeTypes, nodeTypes } from './parts.tsx';
import { TiePopover } from './TiePopover.tsx';
import { pointsTo, tieLabel, viaOf } from './ties.ts';
import type { Reached, Web } from './ties.ts';

export interface AroundTabProps {
  web: Web;
  index: BadgerIndex;
  rank: Map<string, number>;
  focus: string;
  found: Map<string, Reached>;
  /** Entries left out because there are too many to draw. */
  more: number;
  depth: number;
  trail: string[];
  onFocus: (id: string) => void;
}

const DOUBLE_CLICK = 230;

export function AroundTab({ web, index, rank, focus, found, more, depth, trail, onFocus }: AroundTabProps) {
  const rem = useRemPx();
  const story = useStoryFocus();
  const view = useViewFocus();
  const [hover, setHover] = useState<string | null>(null);
  // The entry is read over the diagram, so it opens when asked for (Read, a double click, a click on the entry in
  // the middle) and is never open when the page is come to.
  const [reading, setReading] = useState(false);
  const [cross, setCross] = usePref('graph.cross', false);
  const [line, setLine] = useState<{ id: string; anchor: Anchor } | null>(null);
  const click = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(click.current), []);
  useEffect(() => setHover(null), [focus]);
  useEscape(reading, () => setReading(false));
  // The dock takes a moment to slide open or shut. Once it has, the picture is fitted into the room that is left.
  const [room, setRoom] = useState(reading);
  useEffect(() => {
    const timer = window.setTimeout(() => setRoom(reading), 240);
    return () => window.clearTimeout(timer);
  }, [reading]);

  const { spots, headings } = useMemo(() => arrangeAround(focus, found, web, index, rank, story), [focus, found, web, index, rank, story]);
  const computed = useMemo<Node[]>(() => [
    ...headings.map((h) => ({ id: `head:${h.key}`, type: 'heading', position: toPx(h, rem), data: { type: h.type, count: h.count, act: h.act, w: h.w } })),
    ...spots.map((s) => ({ id: s.id, type: 'spot', position: toPx(s, rem), data: { id: s.id, w: s.w, h: s.h, rich: s.rich, focus: s.hop === 0 } })),
  ], [spots, headings, rem]);
  const { nodes, onNodesChange } = useMeasured(computed);

  const { base, crossing } = useMemo(() => {
    const at = new Map(spots.map((s) => [s.id, s]));
    const away = (id: string) => id !== focus && view.level(id) === 'out';
    const shown = web.ties.flatMap((tie) => {
      const a = at.get(tie.a);
      const b = at.get(tie.b);
      return a && b ? [{ tie, a, b, level: a.hop === b.hop }] : [];
    });
    return {
      crossing: shown.filter((x) => x.level).length,
      base: shown.filter((x) => cross || !x.level).map(({ tie, a, b, level }): Edge => {
        const gap = b.x + b.w / 2 - (a.x + a.w / 2);
        // Two entries in the same column are joined on their outer side.
        const outward = a.x < 0 ? 'l' : 'r';
        return {
          id: tie.id, type: 'tie', source: tie.a, target: tie.b,
          sourceHandle: Math.abs(gap) < 1 ? outward : gap > 0 ? 'r' : 'l',
          targetHandle: Math.abs(gap) < 1 ? outward : gap > 0 ? 'l' : 'r',
          markerStart: pointsTo(tie, tie.a) ? ARROW : undefined,
          markerEnd: pointsTo(tie, tie.b) ? ARROW : undefined,
          data: { label: tieLabel(tie), via: viaOf(tie), outer: a.hop > b.hop ? 'source' : 'target', faint: level || away(tie.a) || away(tie.b), lit: false },
        };
      }),
    };
  }, [web, spots, cross, view, focus]);
  const byId = useMemo(() => new Map(web.ties.map((t) => [t.id, t])), [web]);
  const emphasis = hover && hover !== focus ? hover : null;
  const edges = useMemo(() => (emphasis ? base.map((e) => {
    return e.source === emphasis || e.target === emphasis ? { ...e, data: { ...e.data, lit: true } } : e;
  }) : base), [base, emphasis]);

  const back = trail.slice(0, -1);
  return (
    <div className="cv-stage">
      <div className="cv-stage-main">
        <div className={cx('gr-canvas', emphasis && 'is-hovering')}>
          <BadgerCanvas<Node, Edge>
            nodes={nodes} edges={edges} onNodesChange={onNodesChange} nodeTypes={nodeTypes} edgeTypes={edgeTypes}
            connectionMode={ConnectionMode.Loose} fitKey={`${focus}|${depth}|${spots.length}|${room}`}
            // With the entry open under it, the picture has a third of the height: it keeps a size that can be read, and the rest is panned to.
            fitMinZoom={reading ? 0.75 : undefined}
            nodesDraggable={false} elementsSelectable={false} nodesFocusable={false} edgesFocusable={false} zoomOnDoubleClick={false}
            onNodeClick={(_, n) => {
              if (n.type !== 'spot') return;
              window.clearTimeout(click.current);
              // Wait for a second click: after the first the picture is laid out again, and the second would land on another entry.
              // A click on the entry in the middle opens it under the picture, and closes it when it is open there.
              click.current = window.setTimeout(() => { if (n.id === focus) setReading(!reading); else onFocus(n.id); }, DOUBLE_CLICK);
            }}
            onNodeDoubleClick={(_, n) => { if (n.type !== 'spot') return; window.clearTimeout(click.current); setReading(true); if (n.id !== focus) onFocus(n.id); }}
            onNodeMouseEnter={(_, n) => { if (n.type === 'spot') setHover(n.id); }}
            onNodeMouseLeave={() => setHover(null)}
            onEdgeClick={(e, edge) => setLine({ id: edge.id, anchor: pointAnchor(e) })}
          >
            <Panel position="top-left">
              <div className="gr-over">
                {back.length > 0 && (
                  <nav className="cv-panel gr-trail" aria-label="Where you came from">
                    <IconButton icon="ArrowLeft" size="sm" label="Back" onClick={() => onFocus(back[back.length - 1])} />
                    {back.map((id) => <span key={id} className="row gap-1"><EntityChip id={id} onClick={() => onFocus(id)} /><Icon name="ChevronRight" size="sm" className="faint" /></span>)}
                  </nav>
                )}
              </div>
            </Panel>
            <Panel position="top-right">
              <div className="cv-panel">
                <LinkTo from={focus} trigger={(p) => <Button size="sm" variant="primary" icon="Plus" {...p}>Link to…</Button>} />
                {!reading && <Button size="sm" icon="BookOpen" onClick={() => setReading(true)}>Read</Button>}
              </div>
            </Panel>
            {(crossing > 0 || more > 0) && (
              <Panel position="bottom-right">
                <div className="cv-panel">
                  {more > 0 && <span className="meta">{more} more not drawn</span>}
                  {crossing > 0 && <Toggle checked={cross} onChange={setCross} label={<span className="meta">Lines between entries side by side ({crossing})</span>} />}
                </div>
              </Panel>
            )}
            {found.size === 1 && <Panel position="bottom-center"><div className="cv-panel">Not connected to anything</div></Panel>}
            <KeepInView id={reading ? focus : undefined} />
          </BadgerCanvas>
        </div>
      </div>
      <Dock open={reading} label="Selected entry"><FocusPanel id={focus} web={web} onPick={onFocus} onClose={() => setReading(false)} /></Dock>
      {line && <TiePopover tie={byId.get(line.id)} anchor={line.anchor} onClose={() => setLine(null)} />}
    </div>
  );
}
