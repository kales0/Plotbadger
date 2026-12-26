// How many entries of each kind belong to each version only. Every number opens the list behind it.

import type { Branch, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY, COLLECTION_KEYS } from '../../../shared/schema.ts';
import { EntityChip } from '../../entity/index.ts';
import { cx } from '../../lib/util.ts';
import { Icon, Popover, usePopover } from '../../ui/index.ts';
import { hueOf, nounFor } from './model.ts';
import type { Contents, Group } from './model.ts';

function Cell({ items, label, muted }: { items: Entity[]; label: string; muted?: boolean }) {
  const pop = usePopover();
  if (!items.length) return <span className="faint" aria-label={`${label}: none`}>–</span>;
  return (
    <>
      <button type="button" className={cx('br-cell', muted && 'is-shared')} aria-label={label} {...pop.trigger}>{items.length}</button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="20rem" label={label}>
        <div className="br-cell-list"><p className="label">{label}</p>{items.map((e) => <EntityChip key={e.id} id={e.id} />)}</div>
      </Popover>
    </>
  );
}

const pick = (groups: Group[] | undefined, type: string): Entity[] => groups?.find((g) => g.type === type)?.items ?? [];

export function DiffMatrix({ branches, contents, onSelect }: { branches: Branch[]; contents: Contents; onSelect: (id: string) => void }) {
  const rows = COLLECTION_KEYS.filter((type) => branches.some((b) => pick(contents.own.get(b.id), type).length));
  if (!rows.length) return <p className="meta">Nothing is limited to one version yet</p>;
  return (
    <div className="br-matrix-scroll">
      <table className="br-matrix">
        <thead>
          <tr>
            <th scope="col"><span className="sr-only">Kind of entry</span></th>
            {branches.map((b) => <th key={b.id} scope="col" data-hue={hueOf(b)}><button type="button" className="br-matrix-name" title={b.name} onClick={() => onSelect(b.id)}><span className="br-dot" /><span className="truncate">{b.name}</span></button></th>)}
            <th scope="col">Shared</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((type) => {
            const def = COLLECTION_BY_KEY[type];
            const shared = pick(contents.shared, type);
            return (
              <tr key={type}>
                <th scope="row"><span className="row gap-2" data-hue={def.hue}><Icon name={def.icon} size="sm" className="hue-ink" />{def.plural}</span></th>
                {branches.map((b) => { const items = pick(contents.own.get(b.id), type); return <td key={b.id}><Cell items={items} label={`${nounFor(type, items.length)} only in ${b.name}`} /></td>; })}
                <td><Cell items={shared} label={`${nounFor(type, shared.length)} in every version`} muted /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
