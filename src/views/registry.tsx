// Every view in the app, and the section and tab it lives under. The sidebar, the tab bar, the top bar and the
// command palette are generated from this file.

import { lazy } from 'react';
import type { ComponentType, LazyExoticComponent } from 'react';
import type { CollectionKey, Hue } from '../../shared/types.ts';
import { COLLECTIONS } from '../../shared/schema.ts';
import type { CollectionDef } from '../../shared/schema.ts';

export type SectionId = 'overview' | 'story' | 'cast' | 'places' | 'mystery' | 'world' | 'workshop' | 'review';

export interface ViewDef {
  /** Route id. Collection browsers are "c/<collection>"; navigate('c', 'beats') and navigate('c/beats') both work. */
  id: string;
  label: string;
  icon: string;
  hue: Hue;
  section: SectionId;
  /** Position within the section: its tabs first, then its "More" menu. */
  order: number;
  /** Listed in the section's "More" menu instead of as a tab. */
  more: boolean;
  component: LazyExoticComponent<ComponentType>;
  /** The collection this view shows; its entry count appears beside the label. */
  collection?: CollectionKey;
}

export interface SectionDef {
  id: SectionId;
  label: string;
  icon: string;
  hue: Hue;
  /** Never empty. The first one is where the section opens until she has used another. */
  tabs: ViewDef[];
  more: ViewDef[];
}

/**
 * A view's code is loaded on first visit. If the app was rebuilt while this tab was open, the old
 * file is gone and the load fails: reload the page once to pick up the new build instead of
 * showing an error.
 */
function lazyView(load: () => Promise<{ default: ComponentType }>): LazyExoticComponent<ComponentType> {
  return lazy(() => load().catch((error: unknown) => {
    const key = 'badger.reloadedForBuild';
    if (sessionStorage.getItem(key) !== location.hash) {
      sessionStorage.setItem(key, location.hash);
      location.reload();
      return new Promise<{ default: ComponentType }>(() => undefined); // never resolves: the page is reloading
    }
    throw error;
  }));
}

type Page = Pick<ViewDef, 'icon' | 'hue' | 'component' | 'collection'>;

const PAGES = {
  dashboard: { icon: 'LayoutDashboard', hue: 'lavender', component: lazyView(() => import('./dashboard/DashboardView.tsx')) },
  project: { icon: 'BookMarked', hue: 'peach', component: lazyView(() => import('./project/ProjectView.tsx')) },
  graph: { icon: 'Waypoints', hue: 'teal', component: lazyView(() => import('./graph/GraphView.tsx')) },
  flow: { icon: 'Workflow', hue: 'lavender', component: lazyView(() => import('./flow/FlowView.tsx')) },
  outline: { icon: 'Route', hue: 'lavender', component: lazyView(() => import('./outline/OutlineView.tsx')) },
  walkthrough: { icon: 'Footprints', hue: 'mint', component: lazyView(() => import('./walkthrough/WalkthroughView.tsx')) },
  scripts: { icon: 'ScrollText', hue: 'sand', collection: 'scripts', component: lazyView(() => import('./scripts/ScriptsView.tsx')) },
  branches: { icon: 'GitBranch', hue: 'coral', collection: 'branches', component: lazyView(() => import('./branches/BranchesView.tsx')) },
  dialogue: { icon: 'MessagesSquare', hue: 'teal', collection: 'dialogues', component: lazyView(() => import('./dialogue/DialogueView.tsx')) },
  map: { icon: 'Map', hue: 'mint', component: lazyView(() => import('./map/MapView.tsx')) },
  puzzles: { icon: 'Puzzle', hue: 'sky', collection: 'puzzles', component: lazyView(() => import('./puzzles/PuzzlesView.tsx')) },
  mystery: { icon: 'Eye', hue: 'rose', component: lazyView(() => import('./mystery/MysteryView.tsx')) },
  lore: { icon: 'BookOpen', hue: 'sage', collection: 'lore', component: lazyView(() => import('./lore/LoreView.tsx')) },
  timeline: { icon: 'CalendarClock', hue: 'teal', collection: 'events', component: lazyView(() => import('./timeline/TimelineView.tsx')) },
  inspiration: { icon: 'Lightbulb', hue: 'butter', collection: 'inspirations', component: lazyView(() => import('./inspiration/InspirationView.tsx')) },
  review: { icon: 'Inbox', hue: 'butter', component: lazyView(() => import('./review/ReviewView.tsx')) },
  checks: { icon: 'ShieldCheck', hue: 'mint', component: lazyView(() => import('./checks/ChecksView.tsx')) },
  activity: { icon: 'Activity', hue: 'sky', component: lazyView(() => import('./activity/ActivityView.tsx')) },
  export: { icon: 'Share2', hue: 'lilac', component: lazyView(() => import('./export/ExportView.tsx')) },
} satisfies Record<string, Page>;

type ViewId = keyof typeof PAGES | `c/${CollectionKey}`;
type Placed = [label: string, view: ViewId];

/** Where everything goes. A page of its own is a tab; a plain list that repeats a richer page goes under "More". */
const LAYOUT: (Pick<SectionDef, 'id' | 'label' | 'icon' | 'hue'> & { tabs: Placed[]; more?: Placed[] })[] = [
  {
    id: 'overview', label: 'Overview', icon: 'LayoutDashboard', hue: 'lavender',
    tabs: [['Dashboard', 'dashboard'], ['Project bible', 'project'], ['Connections', 'graph']],
  },
  {
    id: 'story', label: 'Story', icon: 'Route', hue: 'sky',
    tabs: [['Flow', 'outline'], ['Beats', 'walkthrough'], ['Cinematics', 'c/cinematics'], ['Scripts', 'scripts'], ['Branches', 'branches']],
    more: [['Flow canvas', 'flow'], ['All beats', 'c/beats'], ['Acts', 'c/acts'], ['Branches (list)', 'c/branches'], ['Scripts (list)', 'c/scripts']],
  },
  {
    id: 'cast', label: 'Cast', icon: 'UsersRound', hue: 'peach',
    tabs: [['Characters', 'c/characters'], ['Factions', 'c/factions'], ['Dialogue trees', 'dialogue']],
    more: [['Dialogues (list)', 'c/dialogues']],
  },
  {
    // What the player goes to, picks up and works out. The page of places is called Places, as everywhere else.
    id: 'places', label: 'Gameplay', icon: 'Gamepad2', hue: 'mint',
    tabs: [['Places', 'map'], ['Items', 'c/items'], ['Interactables', 'c/interactables'], ['Puzzles', 'puzzles']],
    more: [['Places (list)', 'c/locations'], ['Puzzles (list)', 'c/puzzles']],
  },
  {
    id: 'mystery', label: 'Mystery', icon: 'Eye', hue: 'rose',
    tabs: [['Board', 'mystery'], ['Cases', 'c/cases'], ['Secrets', 'c/secrets'], ['Clues', 'c/clues']],
  },
  {
    // What is true in the story's world and when it happened. Places are under Gameplay, so this is not called World.
    id: 'world', label: 'Lore', icon: 'BookOpen', hue: 'sage',
    tabs: [['Lore', 'lore'], ['World timeline', 'timeline'], ['Themes', 'c/themes'], ['Glossary', 'c/terms']],
    more: [['Lore (list)', 'c/lore'], ['World timeline (list)', 'c/events']],
  },
  {
    id: 'workshop', label: 'Workshop', icon: 'Lightbulb', hue: 'butter',
    tabs: [['Ideas', 'c/ideas'], ['Questions', 'c/questions'], ['Inspiration', 'inspiration'], ['Requests', 'c/requests']],
    more: [['Inspiration (list)', 'c/inspirations']],
  },
  {
    id: 'review', label: 'Review', icon: 'Inbox', hue: 'lilac',
    tabs: [['Review', 'review'], ['Checks', 'checks'], ['Activity', 'activity'], ['Export', 'export']],
  },
];

/** The section for a collection that LAYOUT does not mention, so that one added to the schema later still shows up. */
function homeOf(c: CollectionDef): SectionId {
  switch (c.nav) {
    case 'story': return 'story';
    case 'world': return c.key === 'characters' || c.key === 'factions' ? 'cast' : 'places';
    case 'mystery': return 'mystery';
    case 'logic': return 'world';
    case 'workshop': return 'workshop';
    default: return 'workshop'; // a nav group this file does not know yet
  }
}

const CollectionView = lazyView(() => import('./collection/CollectionView.tsx'));

const SOURCES = new Map<string, Page>([
  ...Object.entries<Page>(PAGES),
  ...COLLECTIONS.map((c): [string, Page] => [`c/${c.key}`, { icon: c.icon, hue: c.hue, collection: c.key, component: CollectionView }]),
]);

const placed = new Set<string>(LAYOUT.flatMap((s) => [...s.tabs, ...(s.more ?? [])]).map(([, id]) => id));

/** The eight sections, in sidebar order. */
export const SECTIONS: SectionDef[] = LAYOUT.map(({ tabs, more = [], ...section }) => {
  const extra = COLLECTIONS.filter((c) => !placed.has(`c/${c.key}`) && homeOf(c) === section.id).map((c): [string, string] => [c.plural, `c/${c.key}`]);
  const build = (list: [string, string][], isMore: boolean, from: number): ViewDef[] => list.flatMap(([label, id], i) => {
    const source = SOURCES.get(id);
    return source ? [{ ...source, id, label, section: section.id, order: from + i, more: isMore }] : [];
  });
  return { ...section, tabs: build(tabs, false, 0), more: build([...more, ...extra], true, tabs.length) };
});

/** Section by section, tabs before the "More" lists. */
export const VIEWS: ViewDef[] = SECTIONS.flatMap((s) => [...s.tabs, ...s.more]);

const BY_ID = new Map(VIEWS.map((v) => [v.id, v]));
const SECTION_BY_ID = new Map(SECTIONS.map((s) => [s.id, s]));

/** The view a route points at. */
export function findView(view: string, arg?: string): ViewDef | undefined {
  return BY_ID.get(view === 'c' ? `c/${arg ?? ''}` : view);
}

/** The section a view belongs to. */
export function sectionOf(view: ViewDef | undefined): SectionDef | undefined {
  return view && SECTION_BY_ID.get(view.section);
}
