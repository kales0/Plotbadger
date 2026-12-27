// What the player knows, beat by beat: the beats in telling order, and under each one what can be found
// there, what comes out there, and what the player believes by then. Drag a clue or secret to another beat to move it.

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent } from 'react';
import type { Beat } from '../../../shared/types.ts';
import { EntityActions, MarkdownEditor, ReviewDot, useFlash, usePlainText } from '../../entity/index.ts';
import { useFocusScroll, useStoryFocus, useViewFocus } from '../../lib/focus.ts';
import { showEntry } from '../../lib/home.ts';
import { patchEntity, useEntity } from '../../lib/store.ts';
import { asString, cx, plural } from '../../lib/util.ts';
import { Icon, IconButton } from '../../ui/index.ts';
import { setFound, setReveal } from './actions.ts';
import { Warnings } from './linkKit.tsx';
import { clueWarnings, related, secretWarnings } from './model.ts';
import type { Mystery, Shown } from './model.ts';

const DRAG = 'application/x-badger-ledger';
type Lane = 'clue' | 'secret';

interface ItemProps { id: string; lane: Lane; asPlayer: boolean; reasons: string; faint: boolean; faded: boolean; hidden: boolean; lit: boolean; selected: boolean; onSelect: (id: string) => void; onHover: (id: string | null) => void }

const Item = memo(function Item({ id, lane, asPlayer, reasons, faint, faded, hidden, lit, selected, onSelect, onHover }: ItemProps) {
  const e = useEntity(id);
  const flash = useFlash(id);
  const reading = asString(e?.firstReading);
  const text = usePlainText(lane === 'secret' ? asString(e?.summary) || asString(e?.truth) : asString(e?.summary));
  const plainReading = usePlainText(reading);
  const name = asString(e?.name) || id;
  const playerClue = asPlayer && lane === 'clue';
  return (
    <div data-item={id} className={cx('mys-item', `is-${lane}`, e?.redHerring === true && !asPlayer && 'is-herring', faint ? 'is-faint' : faded && 'is-unfocused', hidden && 'is-hidden', lit && 'is-lit', selected && 'is-selected', flash && 'flash')} data-hue={lane === 'secret' ? 'rose' : 'coral'}
      draggable onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData(DRAG, JSON.stringify({ id, lane })); }}
      onPointerEnter={() => onHover(id)} onPointerLeave={() => onHover(null)}>
      <button type="button" className="mys-item-main" tabIndex={hidden ? -1 : 0} aria-pressed={selected} onClick={() => onSelect(id)}>
        <Icon name={lane === 'secret' ? 'KeyRound' : asString(e?.kind) === 'deduction' ? 'Lightbulb' : 'Search'} size="sm" />
        <span className="grow">
          {playerClue && plainReading
            ? <span className="mys-item-name is-reading">{plainReading}</span>
            : <span className={cx('mys-item-name', playerClue && 'muted')}>{name}</span>}
          {playerClue && !plainReading && <span className="meta faint mys-item-text">No first reading written</span>}
          {!playerClue && text && <span className="meta mys-item-text clamp-3">{text}</span>}
          {e?.redHerring === true && !asPlayer && <span className="meta mys-item-text">Red herring</span>}
          {!asPlayer && <Warnings reasons={reasons ? reasons.split('\n') : []} />}
        </span>
      </button>
      {!asPlayer && <span className="mys-item-marks"><ReviewDot id={id} small /></span>}
      <EntityActions id={id} className="ent-quiet is-corner" />
    </div>
  );
});

const Belief = memo(function Belief({ id, faint, faded }: { id: string; faint: boolean; faded: boolean }) {
  const e = useEntity(id);
  return (
    <div className={cx('mys-belief', faint ? 'is-faint' : faded && 'is-unfocused')}>
      <MarkdownEditor key={id} value={e?.playerBelieves} label="What the player believes" placeholder="What does the player believe here?" onChange={(v) => patchEntity(id, { playerBelieves: v.trim() ? v : null })} />
    </div>
  );
});

function BeatHead({ beat, current, selected, faded, asPlayer, onView, onHover, onSelect }: { beat: Beat; current: boolean; selected: boolean; faded: boolean; asPlayer: boolean; onView: () => void; onHover: (on: boolean) => void; onSelect: (id: string) => void }) {
  const flash = useFlash(beat.id);
  return (
    <div className={cx('mys-beathead', current && 'is-current', selected && 'is-selected', faded && 'is-unfocused', flash && 'flash')} data-hue="lavender" onPointerEnter={() => onHover(true)} onPointerLeave={() => onHover(false)}>
      {asPlayer
        ? <button type="button" className="mys-dot" aria-label={`Read the story up to ${asString(beat.name)}`} aria-pressed={current} onClick={onView} />
        : <span className="mys-dot" aria-hidden />}
      <button type="button" className={cx('mys-beatname', !!beat.parent && 'is-moment')} aria-pressed={selected} onClick={() => onSelect(beat.id)}>{asString(beat.name) || beat.id}</button>
      <ReviewDot id={beat.id} small />
      <EntityActions id={beat.id} className="ent-quiet is-corner" />
    </div>
  );
}

export interface LedgerProps {
  m: Mystery;
  shown: Shown;
  beats: Beat[];
  nameOf: (id: string) => string;
  asPlayer: boolean;
  /** Beat the player has reached (player's view). */
  viewpoint: string | null;
  onViewpoint: (id: string) => void;
  selected: string | null;
  onSelect: (id: string) => void;
  onAdd: (type: 'clues' | 'secrets', beat: string | null) => void;
}

export function Ledger({ m, shown, beats, nameOf, asPlayer, viewpoint, onViewpoint, selected, onSelect, onAdd }: LedgerProps) {
  const [hovered, setHovered] = useState<string | null>(null);
  const [peek, setPeek] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const leaveTimer = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const story = useViewFocus();
  // The lane names stay put on the left, 7rem wide.
  useFocusScroll(scroller, 'data-beat', beats, useStoryFocus(), 7);
  const isOut = (id: string) => story.level(id) === 'out';
  // What is selected from the dock under the table may be out of sight, and the dock takes room from the table when it
  // opens: bring the selected card into view, and again once the table has its new height. Nothing moves when it is in view already.
  useEffect(() => {
    const table = scroller.current;
    if (!selected || !table) return;
    const key = CSS.escape(selected);
    const show = () => table.querySelector(`[data-item="${key}"], [data-beat="${key}"]`)?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
    show();
    let timer = 0;
    // The dock slides open over several frames: look once the size has stopped changing. Only while it opens: later
    // the table may have been scrolled somewhere else on purpose, and must stay there when the dock grows a little.
    const until = Date.now() + 700;
    const watch = new ResizeObserver(() => { if (Date.now() < until) { window.clearTimeout(timer); timer = window.setTimeout(show, 90); } });
    watch.observe(table);
    return () => { window.clearTimeout(timer); watch.disconnect(); };
  }, [selected]);

  const cells = useMemo(() => {
    const clues = new Map<string, string[]>();
    const secrets = new Map<string, string[]>();
    const put = (map: Map<string, string[]>, key: string, id: string) => { const list = map.get(key); if (list) list.push(id); else map.set(key, [id]); };
    for (const id of shown.clues) put(clues, m.clues.get(id)!.foundIn ?? '', id);
    for (const id of shown.secrets) { const s = m.secrets.get(id)!; if (s.outs.length) for (const b of s.outs) put(secrets, b, id); else put(secrets, '', id); }
    return { clues, secrets };
  }, [m, shown]);

  // How many clues the player holds on arriving at each beat, whatever is filtered into view.
  const heldBefore = useMemo(() => {
    const out = new Map<string, number>();
    let held = 0;
    for (const b of m.beats) { out.set(b.id, held); for (const id of shown.clues) if (m.clues.get(id)!.foundIn === b.id) held++; }
    return out;
  }, [m, shown]);

  const focus = hovered ?? selected;
  const lit = useMemo(() => (focus && (m.clues.has(focus) || m.secrets.has(focus)) ? related(m, focus) : null), [m, focus]);
  const at = asPlayer ? peek ?? viewpoint : null;
  const reached = at === null ? Infinity : m.rank.get(at) ?? Infinity;

  const groups = useMemo(() => {
    const out: { actId: string; beats: Beat[] }[] = [];
    for (const b of beats) {
      const actId = m.actOf(b.id);
      const last = out[out.length - 1];
      if (last?.actId === actId) last.beats.push(b);
      else out.push({ actId, beats: [b] });
    }
    return out;
  }, [beats, m]);

  const looseClues = cells.clues.get('') ?? [];
  const looseSecrets = cells.secrets.get('') ?? [];
  const showLoose = !asPlayer && (looseClues.length > 0 || looseSecrets.length > 0 || beats.length > 0);

  const dropProps = (lane: Lane, beatId: string) => {
    const key = `${lane}|${beatId}`;
    const accepts = (ev: DragEvent) => ev.dataTransfer.types.includes(DRAG);
    return {
      'data-over': over === key || undefined,
      onDragOver: (ev: DragEvent) => { if (!accepts(ev)) return; ev.preventDefault(); ev.dataTransfer.dropEffect = 'move'; window.clearTimeout(leaveTimer.current); if (over !== key) setOver(key); },
      onDragLeave: () => { leaveTimer.current = window.setTimeout(() => setOver((o) => (o === key ? null : o)), 60); },
      onDrop: (ev: DragEvent) => {
        if (!accepts(ev)) return;
        ev.preventDefault();
        setOver(null);
        try {
          const { id, lane: kind } = JSON.parse(ev.dataTransfer.getData(DRAG)) as { id: string; lane: Lane };
          // A clue dropped on the secrets row still means "in this beat": the column decides, the kind is its own.
          if (kind === 'clue') setFound(id, beatId || null);
          else setReveal(id, beatId || null);
        } catch { /* not one of ours */ }
      },
    };
  };

  const items = (ids: string[], lane: Lane, rank: number) => ids.map((id) => (
    <Item key={id} id={id} lane={lane} asPlayer={asPlayer}
      reasons={(lane === 'clue' ? clueWarnings(m.clues.get(id)!, nameOf) : secretWarnings(m.secrets.get(id)!)).join('\n')}
      faint={(lane === 'clue' && rank > reached) || (!!lit && !lit.has(id))} hidden={lane === 'secret' && asPlayer && rank > reached}
      faded={!lit && isOut(id)} lit={!!lit && lit.has(id)} selected={selected === id} onSelect={onSelect} onHover={setHovered} />
  ));

  const cell = (lane: Lane, beatId: string, ids: string[], col: number, rank: number) => {
    const before = lane === 'clue' && beatId ? heldBefore.get(beatId) ?? 0 : 0;
    return (
      <div key={`${lane}|${beatId}`} className="mys-cell" style={{ gridColumn: col, gridRow: lane === 'clue' ? 3 : 4 }} {...dropProps(lane, beatId)}>
        {before > 0 && <span className="meta faint">{plural(before, 'clue')} already found</span>}
        {items(ids, lane, rank)}
        {!asPlayer && beatId && (
          <span className="mys-cell-add"><IconButton icon="Plus" size="sm" label={lane === 'clue' ? 'Clue found here' : 'Secret that comes out here'} onClick={() => onAdd(lane === 'clue' ? 'clues' : 'secrets', beatId)} /></span>
        )}
      </div>
    );
  };

  let col = 2;
  return (
    <div className="mys-ledger-scroll" ref={scroller}>
      <div className="mys-ledger" style={{ gridTemplateColumns: `7rem repeat(${beats.length + (showLoose ? 1 : 0)}, 16rem)` }}>
        <div className="mys-lane is-corner" style={{ gridColumn: 1, gridRow: '1 / span 2' }} />
        <div className="mys-lane" style={{ gridColumn: 1, gridRow: 3 }}><Icon name="Search" size="sm" />Clues</div>
        <div className="mys-lane" style={{ gridColumn: 1, gridRow: 4 }}><Icon name="KeyRound" size="sm" />Comes out</div>
        <div className="mys-lane" style={{ gridColumn: 1, gridRow: 5 }}><Icon name="Eye" size="sm" />The player believes</div>
        {groups.map((g, i) => {
          const start = col;
          col += g.beats.length;
          return (
            <div key={`${g.actId}:${i}`} className="mys-acthead" style={{ gridColumn: `${start} / span ${g.beats.length}`, gridRow: 1 }}>
              {g.actId ? <button type="button" className={cx('title', isOut(g.actId) && 'is-unfocused')} onClick={() => showEntry(g.actId)}>{nameOf(g.actId)}</button> : <span className="title muted">No act</span>}
            </div>
          );
        })}
        {beats.map((b, i) => {
          const rank = m.rank.get(b.id) ?? 0;
          return [
            <div key={`head|${b.id}`} data-beat={b.id} className="mys-headcell" style={{ gridColumn: i + 2, gridRow: 2 }}>
              <BeatHead beat={b} current={asPlayer && at === b.id} selected={selected === b.id} faded={isOut(b.id)} asPlayer={asPlayer} onSelect={onSelect} onView={() => onViewpoint(b.id)} onHover={(on) => { if (asPlayer) setPeek(on ? b.id : null); }} />
            </div>,
            cell('clue', b.id, cells.clues.get(b.id) ?? [], i + 2, rank),
            cell('secret', b.id, cells.secrets.get(b.id) ?? [], i + 2, rank),
            <div key={`belief|${b.id}`} className="mys-cell" style={{ gridColumn: i + 2, gridRow: 5 }}><Belief id={b.id} faint={rank > reached} faded={isOut(b.id)} /></div>,
          ];
        })}
        {showLoose && (
          <>
            <div className="mys-acthead is-loose" style={{ gridColumn: beats.length + 2, gridRow: '1 / span 2' }}><span className="title muted">No beat</span></div>
            <div className="mys-cell is-loose" style={{ gridColumn: beats.length + 2, gridRow: 3 }} {...dropProps('clue', '')}>
              <span className="meta faint">Never found</span>{items(looseClues, 'clue', -1)}
            </div>
            <div className="mys-cell is-loose" style={{ gridColumn: beats.length + 2, gridRow: 4 }} {...dropProps('secret', '')}>
              <span className="meta faint">Never comes out</span>{items(looseSecrets, 'secret', -1)}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
