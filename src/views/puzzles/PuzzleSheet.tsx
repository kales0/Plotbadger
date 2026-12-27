// One puzzle, readable top to bottom: what the player is after, the steps that get there, what it takes
// and what it opens. Every part is edited by clicking it.

import type { Entity } from '../../../shared/types.ts';
import { IN_DOCK_HEAD } from '../../canvas/Dock.tsx';
import { BranchChips, EntityChip, EntityPicker, EntitySheet, FieldNotes, MarkdownEditor, RefField, ReviewDot, StatusSelect } from '../../entity/index.ts';
import { useRows } from '../../lib/drafts.ts';
import { useReorder } from '../../lib/reorder.ts';
import { patchEntity } from '../../lib/store.ts';
import { asRows, asString, asStrings, cx } from '../../lib/util.ts';
import { Button, Icon, IconButton, OptionSelect } from '../../ui/index.ts';
import { DocFields, fieldsOf } from '../mystery/Doc.tsx';
import { Warnings } from '../mystery/linkKit.tsx';
import { applyPicked, dropNeed, dropUnlock, requireThing, setField, unlockThing } from './actions.ts';
import { DIFFICULTIES, UNLOCKABLE } from './model.ts';
import type { PuzzleInfo } from './model.ts';

interface Step extends Record<string, unknown> { action?: string; needs?: string; result?: string }

/** The puzzle as a chain: do this, with this, and this happens. */
function Steps({ e }: { e: Entity }) {
  const list = useRows(asRows<Step>(e.steps), (rows) => patchEntity(e.id, { steps: rows.length ? rows : null }));
  const drag = useReorder((from, to) => list.move(from, to), list.rows.length);
  const setCell = (key: string, field: keyof Step & string) => (v: string) => list.update(list.at(key), (row) => {
    const next = { ...row };
    if (v.trim()) next[field] = v;
    else delete next[field];
    return next;
  });
  return (
    <ol className="puz-steps">
      {list.rows.map((row, i) => {
        const key = list.keys[i];
        return (
          <li key={key} className="puz-step" {...drag.row(i)}>
            <button type="button" className="puz-step-dot" {...drag.handle(i)}><span>{i + 1}</span></button>
            <div className="puz-step-body">
              <MarkdownEditor singleLine value={row.action} className="puz-step-action" label={`Step ${i + 1}: what the player does`} placeholder="What the player does" onChange={setCell(key, 'action')} />
              <div className="puz-step-line"><span className="doc-label">needs</span><MarkdownEditor singleLine value={row.needs} label={`Step ${i + 1}: needs`} placeholder="Nothing" onChange={setCell(key, 'needs')} /></div>
              <div className="puz-step-line"><span className="doc-label">then</span><MarkdownEditor singleLine value={row.result} label={`Step ${i + 1}: what happens`} placeholder="Not written yet" onChange={setCell(key, 'result')} /></div>
            </div>
            <span className="puz-step-tools">
              <IconButton icon="Plus" size="sm" label="Step after this one" onClick={() => { void list.insert(i + 1, {}); }} />
              <IconButton icon="X" size="sm" label="Remove step" onClick={() => { void list.remove(i); }} />
            </span>
          </li>
        );
      })}
      <li className="puz-step-add"><Button variant="ghost" size="sm" icon="Plus" className="ent-add" onClick={() => { void list.insert(list.rows.length, {}); }}>Add step</Button></li>
    </ol>
  );
}

/** Puzzles this one opens: its own list, and puzzles that name it as a requirement. */
export const opensOf = (p: PuzzleInfo, all: Map<string, PuzzleInfo>): string[] => [...new Set([...p.unlocks, ...[...all.values()].filter((x) => x.after.includes(p.id)).map((x) => x.id)])];

const NEEDABLE: ('items' | 'puzzles')[] = ['items', 'puzzles'];

export function NeedsPicker({ p, trigger }: { p: PuzzleInfo; trigger: Parameters<typeof EntityPicker>[0]['trigger'] }) {
  const value = [...p.items, ...p.after];
  return <EntityPicker multi to={NEEDABLE} value={value} exclude={[p.id]} onChange={(ids) => applyPicked(value, ids, (x) => requireThing(p.id, x), (x) => dropNeed(p.id, x))} trigger={trigger} />;
}

export function UnlocksPicker({ p, opens, trigger }: { p: PuzzleInfo; opens: string[]; trigger: Parameters<typeof EntityPicker>[0]['trigger'] }) {
  return <EntityPicker multi to={UNLOCKABLE} value={opens} exclude={[p.id]} onChange={(ids) => applyPicked(opens, ids, (x) => unlockThing(p.id, x), (x) => dropUnlock(p.id, x))} trigger={trigger} />;
}

const SHOWN_ABOVE = ['name', 'summary', 'status', 'branches', 'location', 'beat', 'difficulty', 'goal', 'steps', 'requiresItems', 'requiresPuzzles', 'unlocks', 'story'];
/** Under the chart the head of the dock has the flag and the menu as well. */
const SHOWN_IN_DOCK = [...SHOWN_ABOVE, ...IN_DOCK_HEAD];
/** Where the changes to these are written. */
const IN_HEAD = ['name', 'status', 'branches', 'location', 'beat', 'difficulty'];
const IN_STEPS = ['steps'];
const IN_NEEDS = ['requiresItems', 'requiresPuzzles'];
const IN_UNLOCKS = ['unlocks'];

export function PuzzleSheet({ p, all, inDock }: {
  p: PuzzleInfo; all: Map<string, PuzzleInfo>;
  /** Open under the chart: the dock has the name and the tools in its head, and with room for it the two halves stand side by side. */
  inDock?: boolean;
}) {
  const { e } = p;
  const opens = opensOf(p, all);
  const broken = [...asStrings(e.requiresItems), ...asStrings(e.requiresPuzzles)].filter((x) => !p.items.includes(x) && !p.after.includes(x));
  const brokenOpens = asStrings(e.unlocks).filter((x) => !opens.includes(x));
  return (
    <div className={cx('puz-sheet', inDock && 'cv-dock-cols')}>
      <div className="puz-part">
        <div className="row wrap gap-2">
          <StatusSelect status={e.status} onChange={(status) => setField(e.id, 'status', status)} />
          <RefField to={['locations']} value={e.location} placeholder="Where…" onChange={(v) => setField(e.id, 'location', v)} />
          <RefField to={['beats']} value={e.beat} placeholder="In beat…" onChange={(v) => setField(e.id, 'beat', v)} />
          <OptionSelect value={asString(e.difficulty) || undefined} options={DIFFICULTIES} label="Difficulty" placeholder="Difficulty…" onChange={(v) => setField(e.id, 'difficulty', v)} />
          <BranchChips ids={e.branches} />
          {!inDock && <ReviewDot id={e.id} />}
        </div>
        <FieldNotes id={e.id} keys={IN_HEAD} />
        <DocFields key={`${e.id}.top`} e={e} bare={['summary']} fields={fieldsOf(e, ['summary', 'goal'])} />
        <Warnings reasons={p.warnings} />
        <Steps key={`${e.id}.steps`} e={e} />
        <FieldNotes id={e.id} keys={IN_STEPS} />
      </div>
      <div className="puz-part">
        <div className="puz-inout">
          <div>
            <span className="doc-label">Needs</span>
            <div className="row wrap gap-1">
              {[...p.items, ...p.after, ...broken].map((x) => <EntityChip key={x} id={x} onRemove={() => dropNeed(e.id, x)} />)}
              <NeedsPicker p={p} trigger={(t) => <IconButton icon="Plus" size="sm" label="Add something it needs" {...t} />} />
            </div>
            <FieldNotes id={e.id} keys={IN_NEEDS} />
          </div>
          <Icon name="ArrowRight" className="faint" />
          <div>
            <span className="doc-label">Unlocks</span>
            <div className="row wrap gap-1">
              {opens.concat(brokenOpens).map((x) => <EntityChip key={x} id={x} onRemove={() => dropUnlock(e.id, x)} />)}
              <UnlocksPicker p={p} opens={opens} trigger={(t) => <IconButton icon="Plus" size="sm" label="Add something it unlocks" {...t} />} />
            </div>
            <FieldNotes id={e.id} keys={IN_UNLOCKS} />
          </div>
        </div>
        <EntitySheet id={e.id} omit={inDock ? SHOWN_IN_DOCK : SHOWN_ABOVE} marked={SHOWN_ABOVE} dense />
      </div>
    </div>
  );
}
