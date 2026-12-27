// What the sidebar and the section tab bar share: where a section opens, and the two alert counts.

import { createContext, createElement, useContext, useEffect, useMemo } from 'react';
import type { ReactNode } from 'react';
import { getPref, setPref, usePref } from '../lib/prefs.ts';
import { useRoute } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { plural } from '../lib/util.ts';
import { useHidden, useIssues } from '../views/checks/model.ts';
import { findView } from '../views/registry.tsx';
import type { SectionDef } from '../views/registry.tsx';

type LastViews = Record<string, string>;

const KEY = 'nav.last';
const NONE: LastViews = {};

/** Remembers, per project, the view last used in each section. */
export function useRememberView(): void {
  const { slug, view, arg } = useRoute();
  const def = findView(view, arg);
  useEffect(() => {
    if (!def || !slug) return;
    const last = getPref<LastViews | null>(KEY, NONE, slug) ?? NONE;
    if (last[def.section] !== def.id) setPref(KEY, { ...last, [def.section]: def.id }, slug);
  }, [def, slug]);
}

/** Returns a function giving the view id a section opens on: the last one used there, or its first tab. */
export function useSectionEntry(): (section: SectionDef) => string {
  const [stored] = usePref<LastViews | null>(KEY, NONE);
  return (section) => {
    const id = stored?.[section.id];
    return [...section.tabs, ...section.more].some((v) => v.id === id) ? id! : section.tabs[0].id;
  };
}

/** `review`: changes not reviewed yet. `problems`: the errors the Checks page lists. */
export interface AlertCounts { review: number; problems: number }

export const NO_ALERTS: AlertCounts = { review: 0, problems: 0 };

const Alerts = createContext<AlertCounts>(NO_ALERTS);

/**
 * Works the two counts out once for the whole frame, because running the checks is costly. The errors are counted as
 * the Checks page counts them: files that could not be read, plus the errors she has not hidden, of the active branch
 * unless that page is set to show every branch.
 */
export function AlertsProvider({ children }: { children: ReactNode }) {
  const review = useBadger((s) => Object.keys(s.review).length);
  const files = useBadger((s) => s.problems.length);
  const { issues } = useIssues();
  const { isHidden } = useHidden();
  const [branchOnly] = usePref('checks.branchOnly', true);
  const errors = useMemo(
    () => issues.filter((i) => i.severity === 'error' && (!branchOnly || i.visibleInBranch) && !isHidden(i)).length,
    [issues, isHidden, branchOnly],
  );
  const counts = useMemo(() => ({ review, problems: files + errors }), [review, files, errors]);
  return createElement(Alerts.Provider, { value: counts }, children);
}

/** The counts for the Review section and its tabs. Only reads what `AlertsProvider` worked out. */
export const useAlertCounts = (): AlertCounts => useContext(Alerts);

export const reviewText = (n: number): string => `${plural(n, 'change')} to review`;
export const problemText = (n: number): string => `${plural(n, 'error')} in Checks`;
