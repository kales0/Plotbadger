// Every change the canvas makes to the story data. Lines are looked up again at the moment of the
// edit, because an agent may have changed the beat since it was drawn.

import type { Entity } from '../../../shared/types.ts';
import { quickCreate } from '../../entity/index.ts';
import type { Preset } from '../../entity/index.ts';
import { createEntity, deleteEntity, patchEntity, useBadger } from '../../lib/store.ts';
import { asString, asStrings, plural } from '../../lib/util.ts';
import { confirm } from '../../ui/index.ts';
import { linesOf, nextRows, rowIndex } from './model.ts';
import type { Line, LineKind, Weight } from './model.ts';

const beat = (id: string): Entity | undefined => useBadger.getState().entities[id];
const nameOf = (id: string): string => asString(beat(id)?.name) || id;

export function save(id: string, patch: Record<string, unknown>): void {
  void patchEntity(id, patch).catch(() => undefined);
}

const saveNext = (id: string, rows: unknown[]): void => save(id, { next: rows.length ? rows : null });

export const setWeight = (id: string, weight: Weight): void => save(id, { weight });

/** Join two beats. Does nothing when a line already runs that way. */
export function connect(from: string, to: string): void {
  const source = beat(from);
  if (!source || !beat(to) || from === to || linesOf(source).some((l) => l.to === to)) return;
  saveNext(from, [...nextRows(source), { to, kind: 'then' }]);
}

function editRow(line: Line, edit: (row: Record<string, unknown>) => unknown[]): void {
  const source = beat(line.from);
  const i = rowIndex(source, line);
  if (i < 0) return;
  const rows = [...nextRows(source)];
  rows.splice(i, 1, ...edit(rows[i] as Record<string, unknown>));
  saveNext(line.from, rows);
}

export const setKind = (line: Line, kind: LineKind): void => editRow(line, (row) => [{ ...row, kind }]);
export const removeLine = (line: Line): void => editRow(line, () => []);
export const setLabel = (line: Line, label: string): void => editRow(line, (row) => {
  const { label: _old, ...rest } = row;
  return [label.trim() ? { ...rest, label: label.trim() } : rest];
});

export function reverseLine(line: Line): void {
  const source = beat(line.from);
  const target = beat(line.to);
  const row = nextRows(source)[rowIndex(source, line)];
  if (!target || !row) return;
  const already = linesOf(target).some((l) => l.to === line.from);
  removeLine(line);
  if (!already) saveNext(line.to, [...nextRows(target), { ...(row as object), to: line.from }]);
}

/** Is this beat part of a version of the story that the new beat is not in? */
function reaches(id: string, branches: string[]): boolean {
  const own = asStrings(beat(id)?.branches);
  return branches.length > 0 && (own.length === 0 || own.some((b) => !branches.includes(b)));
}

/**
 * Point an existing line at a beat that was just made between its two ends. The new beat already
 * leads on to the target. When both ends also exist in versions the new beat is not part of, the
 * direct line is kept, otherwise those versions would lose the connection.
 */
export function rerouteThrough(line: Line, middle: string): void {
  const branches = asStrings(beat(middle)?.branches);
  const keep = reaches(line.from, branches) && reaches(line.to, branches);
  editRow(line, (row) => (keep ? [row, { to: middle, kind: line.kind }] : [{ ...row, to: middle }]));
}

/** Make a beat: asks for a name unless the preset has one. Null when cancelled or failed. */
export function makeBeat(preset: Preset): Promise<Entity | null> {
  return asString(preset.name) ? createEntity('beats', preset).catch(() => null) : quickCreate('beats', preset);
}

export async function cutBeats(ids: string[]): Promise<boolean> {
  const title = ids.length === 1 ? `Cut "${nameOf(ids[0])}"?` : `Cut ${ids.length} beats?`;
  if (!(await confirm({ title, confirmLabel: 'Cut', danger: true }))) return false;
  for (const id of ids) save(id, { status: 'cut' });
  return true;
}

export async function deleteBeats(ids: string[]): Promise<boolean> {
  const going = new Set(ids);
  const moments = () => (useBadger.getState().index.byType.beats ?? []).filter((b) => going.has(asString(b.parent)) && !going.has(b.id));
  const inside = moments().length;
  const yes = await confirm({
    title: ids.length === 1 ? `Delete "${nameOf(ids[0])}"?` : `Delete ${ids.length} beats?`,
    message: inside ? `${plural(inside, 'moment')} inside will move up a level.` : undefined,
    confirmLabel: 'Delete',
    danger: true,
  });
  if (!yes) return false;
  for (const child of moments()) {
    let up = asString(child.parent);
    const seen = new Set<string>();
    while (going.has(up) && !seen.has(up)) { seen.add(up); up = asString(beat(up)?.parent); }
    // Its position belonged to the level it was on.
    save(child.id, { parent: up && !going.has(up) ? up : null, pos: null });
  }
  for (const b of useBadger.getState().index.byType.beats ?? []) {
    if (going.has(b.id)) continue;
    const rows = nextRows(b);
    const kept = rows.filter((r) => !(r !== null && typeof r === 'object' && going.has(asString((r as { to?: unknown }).to))));
    if (kept.length !== rows.length) saveNext(b.id, kept);
  }
  for (const id of ids) void deleteEntity(id).catch(() => undefined);
  return true;
}
