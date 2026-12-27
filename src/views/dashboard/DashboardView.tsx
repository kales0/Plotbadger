// The landing page: the story along one line, then as text to read and edit, then the state of everything around it.

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { SnapshotInfo } from '../../../shared/types.ts';
import { MarkdownEditor, NewButton } from '../../entity/index.ts';
import { litBeats, useViewFocus } from '../../lib/focus.ts';
import { useNow } from '../../lib/hooks.ts';
import { getPref, setPref } from '../../lib/prefs.ts';
import { navigate } from '../../lib/router.ts';
import { createSnapshot, listSnapshots, patchProject, useIndex, useBadger } from '../../lib/store.ts';
import { asNumber, asString, copyText, cx, fullDate, plural, timeAgo } from '../../lib/util.ts';
import { StorySpine, useStoryModel } from '../../story/StorySpine.tsx';
import type { StoryModel } from '../../story/storyModel.ts';
import { Button, EmptyState, IconButton, toast } from '../../ui/index.ts';
import { CastList, PlaceList } from './EntryLists.tsx';
import { useOpenSet } from './inplace.tsx';
import { Progress } from './Progress.tsx';
import { ProblemsPanel, RecentPanel, ReviewPanel } from './SidePanels.tsx';
import { ACTS_CLOSED, beatAnchor, STORY_FOLD, StoryText, useActsFoldedAtFirst } from './StoryText.tsx';
import { ToDo } from './ToDo.tsx';
import './DashboardView.css';

function Heading() {
  const title = useBadger((s) => s.project.title);
  const logline = useBadger((s) => s.project.logline);
  return (
    <header className="dash-head">
      <div className="dash-title">
        <div role="heading" aria-level={1}>
          <MarkdownEditor singleLine value={title} className="display" label="Title" placeholder="Title" onChange={(v) => (v.trim() ? patchProject({ title: v.trim() }) : undefined)} />
        </div>
        <MarkdownEditor value={logline} label="Logline" placeholder="Add a logline" onChange={(v) => patchProject({ logline: v.trim() ? v : null })} />
      </div>
    </header>
  );
}

const duration = (min: number): string => (min < 60 ? `${Math.round(min)} min` : `${Math.floor(min / 60)} h${Math.round(min % 60) ? ` ${Math.round(min % 60)} min` : ''}`);

/** Counts under the line. "Core" and "gaps" pick those beats out on it. */
function Facts({ model, lit, onLight }: { model: StoryModel; lit: 'core' | 'gap' | null; onLight: (w: 'core' | 'gap' | null) => void }) {
  const index = useIndex();
  const { core, gap, minutes } = useMemo(() => {
    const n = { core: 0, gap: 0, minutes: 0 };
    for (const id of model.position.keys()) {
      const b = index.byId.get(id);
      if (b?.weight === 'core') n.core++;
      if (b?.weight === 'gap') n.gap++;
      n.minutes += asNumber(b?.minutes) ?? 0;
    }
    return n;
  }, [model, index]);
  const pick = (w: 'core' | 'gap', label: string) => (
    <button type="button" className={cx('dash-fact', lit === w && 'is-on')} aria-pressed={lit === w} onClick={() => onLight(lit === w ? null : w)}>{label}</button>
  );
  return (
    <div className="row wrap gap-4 dash-facts">
      <span className="muted">{plural(model.position.size, 'beat')}</span>
      {core > 0 && pick('core', `${core} core`)}
      {gap > 0 && pick('gap', `${plural(gap, 'gap')} to fill`)}
      <span className="muted">{plural(model.acts.filter((a) => a.id).length, 'act')}</span>
      {minutes > 0 && <span className="muted">{duration(minutes)} estimated</span>}
      <span className="spacer" />
      <Button size="sm" icon="Route" onClick={() => navigate('outline')}>Open the flow</Button>
    </div>
  );
}

function Footer() {
  const dir = useBadger((s) => s.projectDir);
  const slug = useBadger((s) => s.slug);
  const now = useNow();
  const [last, setLast] = useState<SnapshotInfo | null | undefined>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    listSnapshots().then((all) => {
      if (!live) return;
      setFailed(false);
      setLast([...all].sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null);
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [slug]);
  const take = async () => {
    setBusy(true);
    try {
      setLast(await createSnapshot());
      setFailed(false);
      toast('Snapshot taken', { tone: 'ok' });
    } catch { /* the store has shown the error */ } finally { setBusy(false); }
  };
  return (
    <footer className="row wrap gap-3 dash-foot">
      <span className="row gap-1">
        <span className="mono dash-path">{dir}</span>
        <IconButton size="sm" icon="Copy" label="Copy folder path" onClick={() => { void copyText(dir).then((ok) => toast(ok ? 'Path copied' : 'Could not copy the path', { tone: ok ? 'ok' : 'error', key: 'copy' })); }} />
      </span>
      <span className="spacer" />
      {failed ? <span className="meta">Snapshots could not be read</span>
        : last ? <span className="meta" title={fullDate(last.at)}>Last snapshot {timeAgo(last.at, now)}</span>
          : last === null && <span className="meta">No snapshot yet</span>}
      <Button size="sm" icon="Camera" busy={busy} onClick={() => { void take(); }}>Take a snapshot now</Button>
    </footer>
  );
}

export default function DashboardView() {
  const model = useStoryModel();
  const index = useIndex();
  const focus = useViewFocus();
  const closedActs = useOpenSet(ACTS_CLOSED, useActsFoldedAtFirst(model));
  const beats = useOpenSet('dash.beatsOpen');
  const [picked, setPicked] = useState<string | undefined>();
  const [lit, setLit] = useState<'core' | 'gap' | null>(null);

  const highlight = useMemo(() => {
    if (!lit) return litBeats(focus);
    return [...model.position.keys()].filter((id) => asString(index.byId.get(id)?.weight) === lit);
  }, [lit, model, index, focus]);

  /** A click on the line leads to that beat in the text below, opened up. */
  const pick = useCallback((id: string) => {
    const act = model.actOf.get(id) || '-';
    // The beat may be out of sight twice over: in a folded act, and with the whole story folded away.
    const folded = getPref<boolean | null>(STORY_FOLD, null) === false;
    if (folded) setPref(STORY_FOLD, true);
    const wasClosed = closedActs.isOpen(act) || folded;
    if (closedActs.isOpen(act)) closedActs.toggle(act);
    if (!beats.isOpen(id)) beats.toggle(id);
    setPicked(id);
    setTimeout(() => {
      const calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      document.getElementById(beatAnchor(id))?.scrollIntoView({ block: 'start', behavior: calm ? 'auto' : 'smooth' });
    }, wasClosed ? 280 : 30);
  }, [model, closedActs, beats]);

  const blank = model.count === 0 && model.acts.length === 0;
  return (
    <div className="view">
      <div className="view-body">
        <div className="dash">
          <Heading />
          {blank
            ? <EmptyState compact icon="Workflow" hue="lavender" title="No beats yet" actions={<NewButton type="beats" />} />
            : (
              <div className="dash-line">
                <StorySpine size="lg" highlight={highlight} selected={picked} onPick={pick} />
                <Facts model={model} lit={lit} onLight={setLit} />
              </div>
            )}
          <div className="dash-cols">
            <div className="dash-main">
              <ToDo model={model} />
              {!blank && <StoryText model={model} closedActs={closedActs} beats={beats} selected={picked} />}
            </div>
            <aside className="dash-side">
              <div className="dash-side-part">
                <ReviewPanel />
                <ProblemsPanel />
                <RecentPanel />
              </div>
              <div className="dash-side-part">
                <CastList />
                <PlaceList />
                <Progress />
              </div>
            </aside>
          </div>
          <Footer />
        </div>
      </div>
    </div>
  );
}
