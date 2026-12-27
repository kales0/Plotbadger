import { Suspense, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { QuickCreateHost } from './entity/create.tsx';
import { MergeHost } from './entity/merge.tsx';
import { useHotkey } from './lib/hooks.ts';
import { setPref } from './lib/prefs.ts';
import { getRoute, goToProject, navigate, useRoute } from './lib/router.ts';
import { defaultSlug, loadProjects, openProject, useBadger } from './lib/store.ts';
import { asString } from './lib/util.ts';
import { ActivityTicker } from './shell/ActivityTicker.tsx';
import { ChangesBar } from './shell/ChangesControl.tsx';
import { CommandPalette, useTrackRecent } from './shell/CommandPalette.tsx';
import { AgentFeedView } from './shell/AgentFeedView.tsx';
import { DetailDrawer } from './shell/DetailDrawer.tsx';
import { NewProjectForm, NewProjectModal } from './shell/NewProject.tsx';
import { togglePalette } from './shell/palette.ts';
import { SectionTabs } from './shell/SectionTabs.tsx';
import { AlertsProvider, useRememberView } from './shell/sections.ts';
import { Sidebar } from './shell/Sidebar.tsx';
import { Toasts } from './shell/Toasts.tsx';
import { TopBar } from './shell/TopBar.tsx';
import { Button } from './ui/Button.tsx';
import { EmptyState, ErrorBoundary, Spinner } from './ui/Feedback.tsx';
import { IconTile } from './ui/Chip.tsx';
import { LightboxHost } from './ui/Lightbox.tsx';
import { ConfirmHost } from './ui/Modal.tsx';
import { TooltipHost } from './ui/Tooltip.tsx';
import { findView } from './views/registry.tsx';

const RETRY_MS = 2000;

/** Keeps the store pointed at the project named in the URL, picking one when there is none. */
function useProjectFromUrl(): void {
  const { slug } = useRoute();
  const loaded = useBadger((s) => s.projectsLoaded);
  const projects = useBadger((s) => s.projects);
  const [attempt, setAttempt] = useState(0);
  const rechecked = useRef('');

  useEffect(() => {
    if (loaded) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let live = true;
    void loadProjects().then((ok) => { if (!ok && live) timer = setTimeout(() => setAttempt((n) => n + 1), RETRY_MS); });
    return () => { live = false; clearTimeout(timer); };
  }, [loaded, attempt]);

  useEffect(() => {
    if (!loaded) return;
    if (slug && projects.some((p) => p.slug === slug)) {
      if (useBadger.getState().slug !== slug) openProject(slug);
      return;
    }
    // The project may have been created a moment ago by an agent: look again once before giving up.
    if (slug && rechecked.current !== slug) { rechecked.current = slug; void loadProjects(); return; }
    const next = defaultSlug();
    if (next) goToProject(next, 'dashboard', true);
  }, [loaded, projects, slug]);
}

function Centered({ children }: { children: ReactNode }) {
  return <div className="screen">{children}</div>;
}

function FirstProject() {
  return (
    <Centered>
      <div className="ui-card is-padded screen-card stack gap-4">
        <div className="row gap-3"><IconTile icon="Sprout" hue="lavender" size="lg" /><h1 className="head">Welcome to Plotbadger</h1></div>
        <p className="muted">Start a project to hold the story: its beats, characters, places, secrets and the reasoning behind them. You can add more projects at any time.</p>
        <NewProjectForm cta="Create first project" />
      </div>
    </Centered>
  );
}

function Unreachable({ reason }: { reason: string }) {
  return (
    <Centered>
      <EmptyState icon="Unplug" hue="coral" title="Plotbadger's server is not answering">
        <p>{reason}</p>
        <p>Start it with <span className="mono">Start Plotbadger.cmd</span> or <span className="mono">badger start</span>. This page connects by itself as soon as it is back.</p>
        <p className="row screen-retry"><Spinner size="sm" /> Trying again…</p>
      </EmptyState>
    </Centered>
  );
}

function CurrentView() {
  const { view, arg } = useRoute();
  const def = findView(view, arg);
  if (!def) {
    return <EmptyState icon="Compass" title="There is no such view" actions={<Button onClick={() => navigate('dashboard')}>Go to the dashboard</Button>} />;
  }
  const View = def.component;
  return (
    <ErrorBoundary label={def.label} resetKey={def.id}>
      <Suspense fallback={<div className="screen"><Spinner /></div>}><View key={def.id} /></Suspense>
    </ErrorBoundary>
  );
}

function Shell() {
  useTrackRecent();
  useRememberView();
  useHotkey('k', togglePalette);
  // One provider around the whole frame: the sidebar and the tabs read the same counts, worked out once.
  return (
    <AlertsProvider>
      <div className="shell">
        <Sidebar />
        <div className="shell-main">
          <TopBar />
          <SectionTabs />
          <div className="shell-stage">
            <div className="shell-page">
              <main className="shell-view"><CurrentView /></main>
              <ChangesBar />
            </div>
            <DetailDrawer />
            <AgentFeedView />
          </div>
          <ActivityTicker />
        </div>
      </div>
    </AlertsProvider>
  );
}

export function App() {
  useProjectFromUrl();
  const loaded = useBadger((s) => s.projectsLoaded);
  const none = useBadger((s) => s.projectsLoaded && s.projects.length === 0);
  const ready = useBadger((s) => s.ready);
  const error = useBadger((s) => s.loadError);
  const title = useBadger((s) => asString(s.project.title));
  useEffect(() => { document.title = title ? `${title} · Plotbadger` : 'Plotbadger'; }, [title]);
  return (
    <>
      {none ? <FirstProject />
        : ready ? <Shell />
          : error ? <Unreachable reason={error} />
            : <Centered><Spinner label={loaded ? 'Opening project' : 'Connecting'} /></Centered>}
      <CommandPalette />
      <NewProjectModal />
      <QuickCreateHost />
      <MergeHost />
      <ConfirmHost />
      <LightboxHost />
      <Toasts />
      <TooltipHost />
    </>
  );
}
