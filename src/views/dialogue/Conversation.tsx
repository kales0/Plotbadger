// One conversation: who, where and when, and what it gives; then its exchanges as a diagram or an outline.

import { useCallback, useMemo, useState } from 'react';
import { orderedBeats } from '../../../shared/access.ts';
import { collectionOfId } from '../../../shared/schema.ts';
import type { Entity } from '../../../shared/types.ts';
import { EntityActions, EntityChip, EntitySheet, FieldNotes, MarkdownEditor, ReviewDot, Slide, StatusSelect, useFlash } from '../../entity/index.ts';
import { revertField } from '../../lib/changes.ts';
import { useEscape } from '../../lib/overlay.ts';
import { useGlobalPref, usePref } from '../../lib/prefs.ts';
import { patchEntity, useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Button, IconButton, ResizeHandle, SegmentedControl } from '../../ui/index.ts';
import { Diagram } from './Diagram.tsx';
import { makeEdits, useChangedRows, useRowChanges, useTree } from './exchanges.ts';
import type { RowChange, RowChanges } from './exchanges.ts';
import { ExchangePanel } from './ExchangePanel.tsx';
import { REWARDS, WITH } from './kinds.ts';
import { Outline } from './Outline.tsx';
import { RefChip } from './RefChips.tsx';
import { NEW_SIM, standing } from './sim.ts';
import type { Sim } from './sim.ts';
import type { Tree } from './tree.ts';
import { TryIt } from './TryIt.tsx';

const PANEL = 24; // rem
type Mode = 'diagram' | 'outline';
/** Fields the page already shows, left out of the rest of the entry. */
const SHOWN = ['name', 'status', 'character', 'location', 'beat', 'until', 'purpose', 'nodes'];
/** Of those, the ones whose changes are said under the header. The exchanges are marked one by one where they stand. */
const NOTED = SHOWN.filter((key) => key !== 'nodes');

/**
 * What happened to the exchanges as a whole, with the button that puts all of them back. A removed one is on no
 * card and no row, so it is counted here. Putting back needs no question first: it leaves an Undo behind.
 */
function ExchangesNote({ id, changes }: { id: string; changes: RowChanges }) {
  const { change, rows, removed, moved } = changes;
  if (!change) return null;
  const count = (kind: RowChange['kind']) => [...rows.values()].filter((r) => r.kind === kind).length;
  const counts: [number, string][] = [[count('new'), 'new'], [count('changed'), 'changed'], [removed, 'removed']];
  const said = counts.filter(([n]) => n > 0).map(([n, word]) => `${n} ${word}`).join(', ');
  const text = change.op === 'removed' ? 'All exchanges were removed.'
    : change.op === 'added' ? `Exchanges were added: ${said}.`
      : `Exchanges were changed: ${said || (moved ? 'only their order' : 'nothing that shows on this page')}.`;
  return (
    <div className="dlg-exchanges-note">
      <span className="meta">{text}</span>
      <Button size="sm" icon="Undo2" onClick={() => { void revertField(id, change).catch(() => undefined); }}>Revert exchanges</Button>
    </div>
  );
}

function Header({ dialogue, tree, changes, mode, onMode, trying, onTry, foldLabel, onFold }: {
  dialogue: Entity; tree: Tree; changes: RowChanges; mode: Mode; onMode: (mode: Mode) => void; trying: boolean; onTry: () => void; foldLabel: string | null; onFold: () => void;
}) {
  const { id } = dialogue;
  const flash = useFlash(id);
  const [more, setMore] = usePref('dlg.more', false);
  const patch = (key: string) => (value: unknown) => patchEntity(id, { [key]: value === undefined || value === '' ? null : value });
  const set = (key: string) => (value: unknown) => { patch(key)(value).catch(() => undefined); };
  const place = asString(dialogue.location);
  const from = asString(dialogue.beat);
  const until = asString(dialogue.until);
  return (
    <header className={cx('dlg-head', flash && 'flash')}>
      <div className="dlg-head-row">
        <div className="dlg-head-name">
          <MarkdownEditor singleLine value={dialogue.name} className="title" label="Name" placeholder="Name" onChange={(v) => (v.trim() ? patch('name')(v.trim()) : undefined)} />
        </div>
        <ReviewDot id={id} />
        <StatusSelect status={dialogue.status} onChange={set('status')} />
        <span className="spacer" />
        {foldLabel && <Button variant="ghost" size="sm" onClick={onFold}>{foldLabel}</Button>}
        <SegmentedControl<Mode> label="Show as" value={mode} onChange={onMode} options={[{ value: 'diagram', label: 'Diagram', icon: 'Network' }, { value: 'outline', label: 'Outline', icon: 'ListTree' }]} />
        <Button icon="MessagesSquare" aria-pressed={trying} className={cx('dlg-try', trying && 'is-on')} onClick={onTry}>Try it</Button>
        <IconButton icon={more ? 'ChevronUp' : 'ChevronDown'} label={more ? 'Show less' : 'Show more about this conversation'} aria-expanded={more} onClick={() => setMore(!more)} />
        <EntityActions id={id} size="md" />
      </div>
      <div className="dlg-where">
        {asString(dialogue.character) && <span className="meta">With</span>}
        <RefChip to={WITH} value={dialogue.character} add="Who or what" onChange={set('character')} />
        {place && <><span className="meta">at</span><RefChip to={['locations']} value={place} add="Where" onChange={set('location')} /></>}
        {from && <><span className="meta">available from</span><RefChip to={['beats']} value={from} add="Available from" onChange={set('beat')} /></>}
        {until && <><span className="meta">until</span><RefChip to={['beats']} value={until} add="Available until" onChange={set('until')} /></>}
        {!place && <RefChip to={['locations']} value={undefined} add="Where" onChange={set('location')} />}
        {!from && <RefChip to={['beats']} value={undefined} add="Available from" onChange={set('beat')} />}
        {!until && <RefChip to={['beats']} value={undefined} add="Available until" onChange={set('until')} />}
      </div>
      <div className="dlg-purpose">
        <MarkdownEditor value={dialogue.purpose} label="What the player should come away with" placeholder="What the player should come away with" onChange={patch('purpose')} />
      </div>
      <Rewards tree={tree} />
      <FieldNotes id={id} keys={NOTED} />
      <ExchangesNote id={id} changes={changes} />
      <Slide open={more}><div className="dlg-more"><EntitySheet id={id} omit={SHOWN} marked={SHOWN} dense /></div></Slide>
    </header>
  );
}

function Rewards({ tree }: { tree: Tree }) {
  const groups = useMemo(() => {
    const ids = [...new Set(tree.order.flatMap((t) => asStrings(t.row.gives)))];
    return REWARDS.map((r) => ({ ...r, ids: ids.filter((id) => collectionOfId(id)?.key === r.type) })).filter((g) => g.ids.length);
  }, [tree]);
  if (!groups.length) return null;
  return (
    <div className="dlg-rewards" role="group" aria-label="What this conversation gives">
      <span className="label">Gives</span>
      {groups.map((g) => <div key={g.type} className="dlg-run"><span className="meta">{g.label}</span>{g.ids.map((id) => <EntityChip key={id} id={id} />)}</div>)}
    </div>
  );
}

const NO_KEYS: ReadonlySet<string> = new Set();

/** Mount with key={dialogue.id}: selection, folding and the simulator belong to one conversation. */
export function Conversation({ dialogue }: { dialogue: Entity }) {
  const { id } = dialogue;
  const tree = useTree(dialogue.nodes);
  const changed = useChangedRows(id, tree);
  const changes = useRowChanges(id, tree);
  const [savedMode, setMode] = usePref<Mode>('dlg.mode', 'diagram');
  const mode: Mode = savedMode === 'outline' ? 'outline' : 'diagram';
  const [trying, setTrying] = usePref('dlg.try', false);
  const [width, setWidth] = useGlobalPref('split.dlg-side', PANEL);
  const [picked, setPicked] = useState<string | null>(null);
  const [want, setWant] = useState<string | null>(null);
  const [closed, setClosed] = useState(NO_KEYS);
  const [sim, setSim] = useState<Sim>(NEW_SIM);

  const edits = useMemo(() => makeEdits(id, (key) => { setPicked(key); setWant(key); }), [id]);
  const wanted = useCallback(() => setWant(null), []);
  const close = useCallback(() => setPicked(null), []);
  const toggle = useCallback((key: string) => setClosed((cur) => {
    const next = new Set(cur);
    if (!next.delete(key)) next.add(key);
    return next;
  }), []);

  const twig = picked ? tree.byKey.get(picked) : undefined;
  useEscape(!!twig, close);

  const index = useIndex();
  const branch = useBadger((s) => s.activeBranch);
  const beats = useMemo(() => orderedBeats(index, branch), [index, branch]);
  const place = useMemo(() => new Map(beats.map((b, i) => [b.id, i])), [beats]);
  const now = sim.beat ?? asString(dialogue.beat);
  const state = useMemo(() => standing(tree, sim, now, place), [tree, sim, now, place]);
  const marks = trying ? state.marks : undefined;

  const showExchange = mode === 'diagram' && !!twig;
  const allClosed = tree.order.length > 0 && tree.order.every((t) => closed.has(t.row.key));
  return (
    <div className="dlg-talk">
      <Header
        dialogue={dialogue} tree={tree} changes={changes} mode={mode} onMode={setMode} trying={trying} onTry={() => setTrying(!trying)}
        foldLabel={mode === 'outline' && tree.order.length > 1 ? (allClosed ? 'Expand all' : 'Collapse all') : null}
        onFold={() => setClosed(allClosed ? NO_KEYS : new Set(tree.order.map((t) => t.row.key)))}
      />
      <div className="dlg-stage">
        <div className="dlg-main">
          {mode === 'diagram'
            ? <Diagram dialogueId={id} character={asString(dialogue.character)} tree={tree} edits={edits} selected={twig ? picked : null} onSelect={setPicked} marks={marks} changed={changed} edited={changes.rows} />
            : <Outline tree={tree} edits={edits} selected={picked} onSelect={setPicked} closed={closed} onToggle={toggle} marks={marks} changed={changed} edited={changes.rows} want={want} onWanted={wanted} />}
        </div>
        {(showExchange || trying) && (
          <aside className="dlg-side-panel" style={{ width: `${width}rem` }}>
            <ResizeHandle side="left" width={width} min={18} max={44} onResize={setWidth} onReset={() => setWidth(PANEL)} />
            <div className="dlg-side-scroll">
              {showExchange && twig && <ExchangePanel key={twig.row.key} twig={twig} tree={tree} edits={edits} mark={marks?.get(twig.row.key)} change={changes.rows.get(twig.row.key)} want={want} onWanted={wanted} onClose={close} />}
              {trying && <TryIt dialogue={dialogue} tree={tree} sim={sim} onSim={setSim} now={now} beats={beats} place={place} standing={state} onClose={() => setTrying(false)} />}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}
