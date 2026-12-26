// The ways between two places: what they are called, in which directions they go.

import type { ReactNode } from 'react';
import type { CollectionKey } from '../../../shared/types.ts';
import { EntityChip, EntityPicker, MarkdownEditor } from '../../entity/index.ts';
import { patchEntity } from '../../lib/store.ts';
import { asString } from '../../lib/util.ts';
import { Button, Icon, IconButton } from '../../ui/index.ts';
import type { TriggerProps } from '../../ui/index.ts';
import { liveEntity } from '../walkthrough/data.ts';
import type { Way, WayPair } from './places.ts';

type Row = Record<string, unknown>;
const PLACES: CollectionKey[] = ['locations'];

// Rows are changed inside the raw list so that anything unexpected in it survives.
const rawWays = (id: string): unknown[] => { const v = liveEntity(id)?.connections; return Array.isArray(v) ? v : []; };
const goesTo = (row: unknown, to: string): row is Row => !!row && typeof row === 'object' && (row as Row).to === to;
const save = (id: string, rows: unknown[]): Promise<unknown> => patchEntity(id, { connections: rows.length ? rows : null });

/** Adds a way unless there already is one in that direction. */
export function addWay(from: string, to: string, via = ''): void {
  if (from === to || !liveEntity(from) || rawWays(from).some((r) => goesTo(r, to))) return;
  void save(from, [...rawWays(from), { to, ...(via ? { via } : {}) }]).catch(() => undefined);
}

/** `nth`: which of several ways in the same direction. */
function setVia(way: Way, nth: number, via: string): Promise<unknown> {
  let n = 0;
  return save(way.from, rawWays(way.from).map((r) => {
    if (!goesTo(r, way.to) || n++ !== nth) return r;
    const next = { ...r, via: via.trim() };
    if (!via.trim()) delete (next as Row).via;
    return next;
  }));
}

function removeWay(way: Way, nth: number): void {
  let n = 0;
  void save(way.from, rawWays(way.from).filter((r) => !goesTo(r, way.to) || n++ !== nth)).catch(() => undefined);
}

export function WayRows({ pair, autoFocus, onDone }: { pair: WayPair; autoFocus?: boolean; onDone?: () => void }) {
  const seen = new Map<string, number>();
  const backMissing = [[pair.a, pair.b], [pair.b, pair.a]].find(([from]) => !pair.ways.some((w) => w.from === from));
  return (
    <div className="stack gap-1">
      {pair.ways.map((w, i) => {
        const nth = seen.get(w.from) ?? 0;
        seen.set(w.from, nth + 1);
        return (
          <div key={`${w.from}>${nth}`} className="map-way">
            <EntityChip id={w.from} /><Icon name="ArrowRight" size="sm" /><EntityChip id={w.to} />
            <div className="map-way-via"><MarkdownEditor singleLine autoFocus={autoFocus && i === 0} value={w.via} label="Via" placeholder="Via…" onChange={(v) => setVia(w, nth, v)} onSubmit={onDone} /></div>
            <IconButton icon="Trash2" size="sm" variant="danger" label="Remove this way" onClick={() => { removeWay(w, nth); if (pair.ways.length === 1) onDone?.(); }} />
          </div>
        );
      })}
      {backMissing && <div><Button size="sm" variant="ghost" icon="Undo2" onClick={() => addWay(backMissing[0], backMissing[1], pair.ways[0]?.via)}>Also the other way</Button></div>}
    </div>
  );
}

/** Picks a place to connect to. Creates one if the name is new. */
export function AddWay({ id, trigger }: { id: string; trigger: (p: TriggerProps) => ReactNode }) {
  const parent = asString(liveEntity(id)?.parent);
  return <EntityPicker to={PLACES} value={[]} exclude={[id]} createPreset={parent ? { parent } : undefined} onChange={(ids) => { if (ids[0]) addWay(id, ids[0]); }} trigger={trigger} />;
}
