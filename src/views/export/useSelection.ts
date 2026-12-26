// The current export: a quick pick (kept live) or an explicit list, plus settings. Remembered per project.

import { useCallback, useMemo } from 'react';
import type { Entity } from '../../../shared/types.ts';
import { usePref } from '../../lib/prefs.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asRows, asString, asStrings } from '../../lib/util.ts';
import { allows, DEFAULT_SETTINGS, PICKS, resolvePick } from './build.ts';
import type { ExportSettings, Pick, PickKind } from './build.ts';

export interface Selection { pick: Pick | null; ids: string[]; settings: ExportSettings; recipe?: string }
export interface Recipe extends Selection { id: string; name: string }

const EMPTY: Partial<Selection> = {};
const NO_RECIPES: Recipe[] = [];

function readPick(v: unknown): Pick | null {
  const p = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return PICKS.some((x) => x.kind === p.kind) ? { kind: p.kind as PickKind, ...(asString(p.ref) ? { ref: asString(p.ref) } : {}) } : null;
}

/** Stored values may come from an older version of this view. */
function read(raw: unknown): Selection {
  const s = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    pick: readPick(s.pick),
    ids: asStrings(s.ids),
    settings: { ...DEFAULT_SETTINGS, ...(s.settings && typeof s.settings === 'object' ? (s.settings as Partial<ExportSettings>) : {}) },
    recipe: asString(s.recipe) || undefined,
  };
}

export function useSelection() {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const [raw, setRaw] = usePref<Partial<Selection>>('export.current', EMPTY);
  const current = useMemo(() => read(raw), [raw]);
  const { pick, ids, settings } = current;

  const allowed = useMemo(() => allows(index, settings, activeBranch), [index, settings, activeBranch]);
  /** What is actually exported: existing, allowed entries. */
  const chosen = useMemo(() => {
    const wanted = pick ? resolvePick(pick, index, activeBranch) : ids;
    return [...new Set(wanted)].filter((id) => { const e = index.byId.get(id); return !!e && allowed(e); });
  }, [pick, ids, index, activeBranch, allowed]);

  const choosePick = useCallback((next: Pick) => {
    // "About one entry" means the entry and what it connects to.
    const depth = next.kind === 'about' && settings.depth === 0 ? 1 : settings.depth;
    setRaw({ pick: next, ids: [], settings: { ...settings, depth } });
  }, [settings, setRaw]);
  const chooseIds = useCallback((next: string[]) => setRaw({ pick: null, ids: next, settings }), [settings, setRaw]);
  const setSettings = useCallback((patch: Partial<ExportSettings>) => setRaw({ pick, ids, settings: { ...settings, ...patch } }), [pick, ids, settings, setRaw]);
  const applyRecipe = useCallback((r: Recipe) => setRaw({ pick: r.pick, ids: r.ids, settings: r.settings, recipe: r.id }), [setRaw]);

  return { current, chosen, allowed: allowed as (e: Entity) => boolean, choosePick, chooseIds, setSettings, applyRecipe, index, activeBranch };
}

export type SelectionState = ReturnType<typeof useSelection>;

export function useRecipes() {
  const [raw, setRaw] = usePref<Recipe[]>('export.recipes', NO_RECIPES);
  const recipes = useMemo(() => asRows<Record<string, unknown>>(raw)
    .map((r): Recipe => ({ ...read(r), id: asString(r.id), name: asString(r.name), recipe: undefined }))
    .filter((r) => r.id && r.name), [raw]);
  return { recipes, setRecipes: setRaw };
}
