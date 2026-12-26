// Quick picks and the selections she saved under a name.

import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { EntityPicker } from '../../entity/index.ts';
import { asNumber, asString, cx } from '../../lib/util.ts';
import { Button, Field, Icon, IconButton, IconTile, Menu, Popover, TextInput, toast, usePopover } from '../../ui/index.ts';
import type { TriggerProps } from '../../ui/index.ts';
import { describeSelection, nameOf, PICKS, resolvePick } from './build.ts';
import type { PickKind } from './build.ts';
import { useRecipes } from './useSelection.ts';
import type { SelectionState } from './useSelection.ts';

function PickRow({ icon, hue, label, detail, count, active, more, onClick, trigger }: {
  icon: string; hue?: (typeof PICKS)[number]['hue']; label: string; detail?: string; count?: number; active: boolean; more?: boolean; onClick?: () => void; trigger?: TriggerProps;
}) {
  return (
    <button type="button" className={cx('exp-pick', active && 'is-active')} aria-pressed={active} onClick={onClick} {...trigger}>
      <IconTile size="sm" icon={icon} hue={hue} />
      <span className="truncate grow">{label}{detail && <span className="muted">: {detail}</span>}</span>
      {count !== undefined && <span className="meta">{count}</span>}
      {more && <Icon name="ChevronDown" size="sm" className="faint" />}
    </button>
  );
}

export function Picks({ state }: { state: SelectionState }) {
  const { current, chosen, allowed, choosePick, applyRecipe, index, activeBranch } = state;
  const { recipes, setRecipes } = useRecipes();
  const active = current.recipe ? undefined : current.pick?.kind;
  const ref = current.pick?.ref ?? '';

  const counts = useMemo(() => {
    const n = new Map<PickKind, number>();
    for (const p of PICKS) {
      if (p.kind === 'act' || p.kind === 'about') continue;
      n.set(p.kind, resolvePick({ kind: p.kind }, index, activeBranch).filter((id) => { const e = index.byId.get(id); return !!e && allowed(e); }).length);
    }
    return n;
  }, [index, activeBranch, allowed]);
  const acts = useMemo(() => (index.byType.acts ?? []).filter(allowed)
    .sort((a, b) => (asNumber(a.order) ?? 1e9) - (asNumber(b.order) ?? 1e9) || asString(a.name).localeCompare(asString(b.name))), [index, allowed]);

  const remove = (id: string, name: string) => {
    const before = recipes;
    setRecipes(recipes.filter((r) => r.id !== id));
    toast(`Removed "${name}"`, { icon: 'Trash2', action: { label: 'Undo', run: () => setRecipes(before) } });
  };

  return (
    <div className="exp-picks">
      {recipes.map((r) => (
        <div key={r.id} className="exp-recipe">
          <PickRow icon="Star" hue="butter" label={r.name} active={current.recipe === r.id} count={current.recipe === r.id ? chosen.length : undefined} onClick={() => applyRecipe(r)} />
          <IconButton size="sm" icon="X" label={`Remove ${r.name}`} onClick={() => remove(r.id, r.name)} />
        </div>
      ))}
      {recipes.length > 0 && <hr />}
      {PICKS.map((p) => {
        const on = active === p.kind;
        if (p.kind === 'act') {
          if (!acts.length) return null;
          return (
            <Menu key={p.kind} label="Choose an act" items={acts.map((a) => ({ label: asString(a.name) || a.id, checked: on && ref === a.id, onSelect: () => choosePick({ kind: 'act', ref: a.id }) }))}
              trigger={(t) => <PickRow icon={p.icon} hue={p.hue} label={p.label} detail={on ? nameOf(index, ref) : undefined} count={on ? chosen.length : undefined} active={on} more trigger={t} />} />
          );
        }
        if (p.kind === 'about') {
          return (
            <EntityPicker key={p.kind} to="any" allowCreate={false} placeholder="Search entries" value={on && ref ? [ref] : []} onChange={(ids) => { if (ids[0]) choosePick({ kind: 'about', ref: ids[0] }); }}
              trigger={(t) => <PickRow icon={p.icon} hue={p.hue} label={on ? 'Everything about' : p.label} detail={on ? nameOf(index, ref) : undefined} active={on} more trigger={t} />} />
          );
        }
        if (p.kind === 'branch' && !activeBranch) return null;
        return (
          <PickRow key={p.kind} icon={p.icon} hue={p.hue} label={p.label} detail={p.kind === 'branch' && activeBranch ? nameOf(index, activeBranch) : undefined}
            count={counts.get(p.kind)} active={on} onClick={() => choosePick({ kind: p.kind })} />
        );
      })}
    </div>
  );
}

/** "Save this selection as…" */
export function SaveRecipe({ state }: { state: SelectionState }) {
  const { current, index, activeBranch } = state;
  const { recipes, setRecipes } = useRecipes();
  const pop = usePopover();
  const [name, setName] = useState('');
  const open = () => { if (!pop.open) setName(describeSelection(current.pick, current.ids, index, activeBranch)); pop.trigger.onClick(); };
  const same = recipes.find((r) => r.name.toLowerCase() === name.trim().toLowerCase());
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const id = same?.id ?? `r${Date.now().toString(36)}`;
    const recipe = { id, name: name.trim(), pick: current.pick, ids: current.ids, settings: current.settings };
    setRecipes(same ? recipes.map((r) => (r.id === id ? recipe : r)) : [...recipes, recipe]);
    state.applyRecipe(recipe);
    pop.close();
    toast(`Saved "${recipe.name}"`, { tone: 'ok' });
  };
  return (
    <>
      <Button size="sm" variant="ghost" icon="Star" {...pop.trigger} onClick={open}>Save this selection as…</Button>
      <Popover open={pop.open} onClose={pop.close} anchor={pop.anchor} width="18rem" label="Save this selection">
        <form className="stack exp-save" onSubmit={submit}>
          <Field label="Name"><TextInput autoFocus value={name} onChange={setName} onFocus={(e) => e.currentTarget.select()} /></Field>
          <div className="row"><span className="spacer" /><Button type="submit" variant="primary" size="sm" disabled={!name.trim()}>{same ? 'Replace' : 'Save'}</Button></div>
        </form>
      </Popover>
    </>
  );
}

