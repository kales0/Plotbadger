// Who the player could suspect, one row each. Every cell is edited by clicking it.

import type { Entity } from '../../../shared/types.ts';
import { EntityChip, EntityPicker, MarkdownEditor } from '../../entity/index.ts';
import { useRows } from '../../lib/drafts.ts';
import { useReorder } from '../../lib/reorder.ts';
import { patchEntity } from '../../lib/store.ts';
import { asString, asStrings, cx } from '../../lib/util.ts';
import { Button, Icon, IconButton } from '../../ui/index.ts';
import { addTo, removeFrom } from './actions.ts';
import { suspectsOf } from './model.ts';
import type { Suspect } from './model.ts';

const COLUMNS: { key: keyof Suspect & string; label: string }[] = [
  { key: 'motive', label: 'Motive' }, { key: 'means', label: 'Means' }, { key: 'opportunity', label: 'Opportunity' },
  { key: 'alibi', label: 'Alibi, their story' }, { key: 'truth', label: 'The truth about them' },
];

const saveRows = (id: string) => (rows: Suspect[]) => patchEntity(id, { suspects: rows.length ? rows : null });

/** Choose a character or faction to add as a suspect. */
export function AddSuspect({ e, chip }: { e: Entity; chip?: boolean }) {
  const rows = suspectsOf(e);
  const here = rows.map((r) => asString(r.who)).filter(Boolean);
  return (
    <EntityPicker
      to={['characters', 'factions']} value={[]} exclude={here}
      onChange={([who]) => { if (who) void saveRows(e.id)([...rows, { who }]).catch(() => undefined); }}
      trigger={(p) => (chip
        ? <button type="button" className="sheet-add" {...p}><Icon name="Plus" size="sm" />Suspect</button>
        : <Button variant="ghost" size="sm" icon="Plus" className="ent-add" {...p}>Add suspect</Button>)}
    />
  );
}

export function Suspects({ e }: { e: Entity }) {
  const list = useRows(suspectsOf(e), saveRows(e.id));
  const drag = useReorder((from, to) => list.move(from, to), list.rows.length);
  const culprits = asStrings(e.culprits);
  const setCell = (key: string, field: string) => (v: string) => list.update(list.at(key), (row) => {
    const next = { ...row };
    if (v.trim()) next[field] = v;
    else delete next[field];
    return next;
  });
  return (
    <div className="mys-suspects-wrap">
      <table className="mys-suspects">
        <thead><tr><th>Suspect</th>{COLUMNS.map((c) => <th key={c.key}>{c.label}</th>)}<th aria-label="Row actions" /></tr></thead>
        <tbody>
          {list.rows.map((row, i) => {
            const key = list.keys[i];
            const who = asString(row.who);
            const guilty = !!who && culprits.includes(who);
            return (
              <tr key={key} {...drag.row(i)}>
                <td>
                  <span className="mys-suspect-who">
                    <button type="button" className="ent-grip" {...drag.handle(i)}><Icon name="GripVertical" size="sm" /></button>
                    {who
                      ? <EntityChip id={who} />
                      : <EntityPicker to={['characters', 'factions']} value={[]} onChange={([id]) => { void list.update(list.at(key), (r) => ({ ...r, who: id })); }}
                        trigger={(p) => <button type="button" className="ui-optsel is-empty" {...p}><span>Who?</span></button>} />}
                    {who && (
                      <button type="button" className={cx('mys-guilty', guilty && 'is-on')} aria-pressed={guilty} title={guilty ? 'Responsible' : 'Mark as responsible'}
                        onClick={() => (guilty ? removeFrom(e.id, 'culprits', who) : addTo(e.id, 'culprits', who))}>
                        <Icon name="Target" size="sm" />{guilty && <span>Responsible</span>}
                      </button>
                    )}
                  </span>
                </td>
                {COLUMNS.map((c) => (
                  <td key={c.key}><MarkdownEditor singleLine={c.key !== 'truth'} value={row[c.key]} placeholder="–" label={`${c.label}, suspect ${i + 1}`} onChange={setCell(key, c.key)} /></td>
                ))}
                <td><IconButton icon="X" size="sm" label="Remove suspect" className="mys-row-x" onClick={() => { void list.remove(i); }} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <AddSuspect e={e} />
    </div>
  );
}
