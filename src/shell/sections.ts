// What the sidebar and the section tab bar share: where a section opens, and the two alert counts.

import { useEffect } from 'react';
import { getPref, setPref, usePref } from '../lib/prefs.ts';
import { useRoute } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { plural } from '../lib/util.ts';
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

export interface AlertCounts { review: number; problems: number }

export const NO_ALERTS: AlertCounts = { review: 0, problems: 0 };

/** Changes not reviewed yet; files that could not be read plus links that lead nowhere. */
export function useAlertCounts(): AlertCounts {
  const review = useBadger((s) => Object.keys(s.review).length);
  const problems = useBadger((s) => s.problems.length + s.index.broken.length);
  return { review, problems };
}

export const reviewText = (n: number): string => `${plural(n, 'change')} to review`;
export const problemText = (n: number): string => plural(n, 'problem');
