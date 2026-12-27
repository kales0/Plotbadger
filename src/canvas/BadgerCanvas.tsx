// The standard canvas: React Flow, themed from tokens, with pan/zoom controls, an optional
// minimap, a dotted background, and "click an entity node to open it" built in.
// Every node-and-line view in the app uses this so they look and behave alike.

import { useCallback, useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Background, BackgroundVariant, Controls, MarkerType, MiniMap, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import type { Edge, EdgeTypes, Node, NodeTypes, ReactFlowProps } from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import './canvas.css';
import { useOpenEntry } from '../entity/inPlace.ts';
import { useTheme } from '../lib/theme.ts';
import { cx } from '../lib/util.ts';
import { EntityNode } from './EntityNode.tsx';
import { BadgerEdge } from './BadgerEdge.tsx';

const BASE_NODE_TYPES: NodeTypes = { entity: EntityNode };
const BASE_EDGE_TYPES: EdgeTypes = { badger: BadgerEdge };

/** Arrow head for edges: spread into an edge as `markerEnd: ARROW`. */
export const ARROW = { type: MarkerType.ArrowClosed, width: 16, height: 16, color: 'var(--ink-3)' } as const;

export interface BadgerCanvasProps<N extends Node = Node, E extends Edge = Edge> extends Omit<ReactFlowProps<N, E>, 'nodeTypes' | 'edgeTypes'> {
  /** Extra node / edge types. "entity" and "badger" are always available. Keep these objects stable (module constants). */
  nodeTypes?: NodeTypes;
  edgeTypes?: EdgeTypes;
  minimap?: boolean;
  /** When this value changes the canvas re-fits the view (e.g. node count, layout version, filter). */
  fitKey?: string | number;
  /** The fit never makes the picture smaller than this: what does not fit is reached by panning. Without it the whole picture is always shown. */
  fitMinZoom?: number;
  /** Clicking a node of type "entity" opens the entry where the canvas stands (entity/inPlace.ts), or else goes to it on its own page, unless this is false. */
  openOnClick?: boolean;
  /** The view frames and moves the camera itself: no automatic fit and no standard zoom buttons (render your own <Controls> as a child). */
  ownCamera?: boolean;
  /** Overlays: toolbars, legends. Position them with the .cv-panel classes or React Flow's <Panel>. */
  children?: ReactNode;
  className?: string;
}

function AutoFit({ fitKey, minZoom }: { fitKey?: string | number; minZoom?: number }) {
  const flow = useReactFlow();
  const first = useRef(true);
  useEffect(() => {
    const id = window.setTimeout(() => { void flow.fitView({ padding: 0.18, maxZoom: 1, ...(minZoom ? { minZoom } : {}), duration: first.current ? 0 : 250 }); first.current = false; }, 60);
    return () => window.clearTimeout(id);
  }, [fitKey, minZoom, flow]);
  return null;
}

function Inner<N extends Node, E extends Edge>({ nodeTypes, edgeTypes, minimap, fitKey, fitMinZoom, openOnClick = true, ownCamera, children, className, onNodeClick, ...rest }: BadgerCanvasProps<N, E>) {
  const theme = useTheme();
  const open = useOpenEntry();
  const types = useRef({ nodes: nodeTypes ? { ...BASE_NODE_TYPES, ...nodeTypes } : BASE_NODE_TYPES, edges: edgeTypes ? { ...BASE_EDGE_TYPES, ...edgeTypes } : BASE_EDGE_TYPES });
  const click = useCallback<NonNullable<ReactFlowProps<N, E>['onNodeClick']>>((event, node) => {
    onNodeClick?.(event, node);
    const id = (node.data as { id?: unknown } | undefined)?.id;
    if (openOnClick && node.type === 'entity' && typeof id === 'string' && !event.defaultPrevented) open(id);
  }, [onNodeClick, openOnClick, open]);
  return (
    <div className={cx('badger-canvas', className)} data-own-zoom>
      <ReactFlow<N, E>
        colorMode={theme}
        nodeTypes={types.current.nodes}
        edgeTypes={types.current.edges}
        minZoom={0.15}
        maxZoom={2}
        proOptions={{ hideAttribution: true }}
        nodesConnectable={false}
        deleteKeyCode={null}
        onNodeClick={click}
        {...rest}
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1.4} color="var(--line-strong)" />
        {!ownCamera && <Controls showInteractive={false} position="bottom-left" />}
        {minimap ? <MiniMap pannable zoomable position="bottom-right" nodeColor="var(--line-strong)" maskColor="var(--overlay)" /> : null}
        {!ownCamera && <AutoFit fitKey={fitKey} minZoom={fitMinZoom} />}
        {children}
      </ReactFlow>
    </div>
  );
}

/** Wraps its own ReactFlowProvider. Use <CanvasProvider> yourself only if code outside needs useReactFlow(). */
export function BadgerCanvas<N extends Node = Node, E extends Edge = Edge>(props: BadgerCanvasProps<N, E>) {
  return <ReactFlowProvider><Inner<N, E> {...props} /></ReactFlowProvider>;
}
