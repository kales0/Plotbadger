// The chosen entry, to be read: what it is, and each of its connections as a short sentence that can be
// followed or removed.

import { Fragment, useCallback, useMemo } from 'react';
import type { Entity } from '../../../shared/types.ts';
import type { RefEdge } from '../../../shared/graph.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { EntityChip, EntitySheet, MarkdownEditor, PickContext, ReviewDot, StatusSelect, useFlash } from '../../entity/index.ts';
import { showEntry } from '../../lib/home.ts';
import { openEntity } from '../../lib/router.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, cx } from '../../lib/util.ts';
import { Button, Icon, IconButton, IconTile } from '../../ui/index.ts';
import { LinkTo } from './LinkTo.tsx';
import { canRemove, fieldNameOf, otherEnd, removeEdge } from './ties.ts';
import type { Web } from './ties.ts';

const OMIT = ['name', 'summary', 'status', 'connections'];

interface Sentence { key: string; rel: string; out: boolean; edges: RefEdge[] }

function sentences(id: string, web: Web): Sentence[] {
  const groups = new Map<string, Sentence>();
  for (const tie of web.near.get(id) ?? []) for (const edge of tie.edges) {
    const out = edge.from === id;
    const key = `${out ? 'out' : 'in'}:${edge.rel}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { key, rel: edge.rel, out, edges: [edge] });
    else if (!g.edges.some((e) => e.from === edge.from && e.to === edge.to && e.via === edge.via)) g.edges.push(edge);
  }
  return [...groups.values()].sort((a, b) => Number(a.rel === 'mentions') - Number(b.rel === 'mentions') || Number(b.out) - Number(a.out));
}

function Connection({ edge, id, onPick }: { edge: RefEdge; id: string; onPick: (id: string) => void }) {
  const other = edge.from === id ? edge.to : edge.from;
  return (
    <span className="gr-conn">
      <EntityChip id={other} onClick={() => onPick(other)} />
      {edge.note && edge.note !== edge.rel ? <span className="meta">{edge.note}</span> : null}
      {canRemove(edge)
        ? <IconButton icon="X" size="sm" label="Remove this connection" className="gr-quiet" onClick={() => removeEdge(edge)} />
        : <IconButton icon="Pencil" size="sm" label={`Edit in ${fieldNameOf(edge)}`} className="gr-quiet" onClick={() => (edge.from === id ? showEntry(id) : onPick(edge.from))} />}
    </span>
  );
}

export interface FocusPanelProps {
  id: string;
  web: Web;
  onPick: (id: string) => void;
  onClose: () => void;
  /** Offered in the whole-story map, where the entry is not the centre yet. */
  onCentre?: () => void;
}

export function FocusPanel({ id, web, onPick, onClose, onCentre }: FocusPanelProps) {
  const entity = useEntity(id);
  const flash = useFlash(id);
  const groups = useMemo(() => sentences(id, web), [id, web]);
  // A name in the text is followed like the connections above it: on this page, where the entry is part of the picture.
  const pick = useCallback((other: string) => {
    if (other === id) return;
    if (web.nodes.has(other)) onPick(other); else showEntry(other);
  }, [id, web, onPick]);
  if (!entity) return null;
  const def = COLLECTION_BY_KEY[entity.type];
  const save = (patch: Partial<Entity>) => patchEntity(id, patch);
  const count = new Set((web.near.get(id) ?? []).map((t) => otherEnd(t, id))).size;
  return (
    <PickContext.Provider value={pick}>
    <div className="gr-focus" key={id}>
      <div className={cx('row gap-2', flash && 'flash')}>
        <IconTile icon={def?.icon ?? 'Circle'} hue={def?.hue} size="sm" />
        <span className="meta">{def?.singular}</span>
        <StatusSelect status={entity.status} onChange={(status) => { void save({ status: status as Entity['status'] }).catch(() => undefined); }} />
        <ReviewDot id={id} />
        <span className="spacer" />
        <IconButton icon="PanelRight" size="sm" label="Open in panel" onClick={() => openEntity(id)} />
        <IconButton icon="X" size="sm" label="Close" onClick={onClose} />
      </div>
      <MarkdownEditor singleLine className="title" label="Name" value={entity.name} placeholder="Name" onChange={(name) => (name.trim() ? save({ name }) : undefined)} />
      <MarkdownEditor label={def?.summaryLabel ?? 'Summary'} value={entity.summary} placeholder={`Add ${(def?.summaryLabel ?? 'summary').toLowerCase()}`} onChange={(summary) => save({ summary })} />
      <div className="row wrap gap-2">
        <LinkTo from={id} trigger={(p) => <Button size="sm" icon="Plus" {...p}>Link to…</Button>} />
        {onCentre && <Button size="sm" icon="Waypoints" onClick={onCentre}>Show around this</Button>}
      </div>
      {count === 0 ? <p className="meta">Not connected to anything</p> : (
        <dl className="gr-conns">
          {groups.map((g) => (
            <Fragment key={g.key}>
              <dt className="meta"><Icon name={g.out ? 'ArrowRight' : 'ArrowLeft'} size="sm" />{g.out ? g.rel : <>{g.rel} <span className="strong">this</span></>}</dt>
              <dd>{g.edges.map((e) => <Connection key={`${e.from}>${e.to}:${e.via}`} edge={e} id={id} onPick={onPick} />)}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      <EntitySheet id={id} omit={OMIT} dense />
    </div>
    </PickContext.Provider>
  );
}
