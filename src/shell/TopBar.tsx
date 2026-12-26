import type { Hue } from '../../shared/types.ts';
import { createAndOpen } from '../entity/create.tsx';
import { navigate, useRoute } from '../lib/router.ts';
import { resetScale, SCALE_MAX, SCALE_MIN, stepScale, useScale } from '../lib/scale.ts';
import { setActiveBranch, useCollection, useEntity, useBadger } from '../lib/store.ts';
import { toggleTheme, useTheme } from '../lib/theme.ts';
import { toast } from '../lib/toast.ts';
import { asString, copyText, cx } from '../lib/util.ts';
import { IconButton } from '../ui/Button.tsx';
import { Kbd } from '../ui/Feedback.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Popover.tsx';
import type { MenuItem } from '../ui/Popover.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import { findView, sectionOf } from '../views/registry.tsx';
import { FocusControl } from './FocusControl.tsx';
import { openPalette } from './palette.ts';
import { QuickCapture } from './QuickCapture.tsx';

/** The colour an author gave a branch, or the default branch hue. */
const branchHue = (color: unknown): Hue => (asString(color) as Hue) || 'coral';

function BranchSelector() {
  const active = useBadger((s) => s.activeBranch);
  const branches = useCollection('branches', { allBranches: true });
  const cur = useEntity(active ?? undefined);
  const items: MenuItem[] = [
    { label: 'All branches', icon: 'Layers', checked: !active, onSelect: () => setActiveBranch(null) },
    ...(branches.length ? ['divider' as const] : []),
    ...branches.map((b): MenuItem => ({
      label: <span className="truncate">{asString(b.name) || b.id}</span>, icon: 'GitBranch', hue: branchHue(b.color), hint: asString(b.state) || undefined,
      checked: b.id === active, onSelect: () => setActiveBranch(b.id),
    })),
    'divider',
    { label: 'New branch…', icon: 'Plus', onSelect: () => { void createAndOpen('branches'); } },
    { label: 'Compare branches', icon: 'Columns2', onSelect: () => navigate('branches') },
  ];
  return (
    <Menu
      label="Story branch" placement="bottom-end" width="17rem" items={items}
      trigger={(p) => (
        <button type="button" className={cx('top-branch', cur && 'is-set')} data-hue={cur ? branchHue(cur.color) : 'slate'} aria-label={`Showing ${cur ? `the branch ${asString(cur.name)}` : 'all branches'}`} {...tipProps('Which version of the story to show')} {...p}>
          <Icon name={cur ? 'GitBranch' : 'Layers'} />
          <span className="truncate">{cur ? asString(cur.name) || cur.id : 'All branches'}</span>
          <Icon name="ChevronDown" size="sm" />
        </button>
      )}
    />
  );
}

function ConnectionDot() {
  const connected = useBadger((s) => s.connected);
  return (
    <span className={cx('top-live', !connected && 'is-off')} role="status" {...tipProps(connected ? 'Connected. Changes to the files appear here as they happen.' : 'The connection to the Plotbadger server was lost. Trying again…')}>
      <span className="top-live-dot" />
      <span className="top-live-text">{connected ? 'Live' : 'Reconnecting…'}</span>
    </span>
  );
}

function ScaleControl() {
  const scale = useScale();
  return (
    <span className="top-scale" role="group" aria-label="Interface size">
      <IconButton icon="Minus" size="sm" label="Smaller (Ctrl −)" disabled={scale <= SCALE_MIN} onClick={() => stepScale(-1)} />
      <button type="button" className="meta top-scale-value" onClick={resetScale} aria-label={`Size ${Math.round(scale * 100)} percent. Reset`} {...tipProps('Reset size (Ctrl 0)')}>{Math.round(scale * 100)}%</button>
      <IconButton icon="Plus" size="sm" label="Larger (Ctrl +)" disabled={scale >= SCALE_MAX} onClick={() => stepScale(1)} />
    </span>
  );
}

export function TopBar() {
  const route = useRoute();
  const section = sectionOf(findView(route.view, route.arg));
  const theme = useTheme();
  const projectDir = useBadger((s) => s.projectDir);
  const copyPath = async () => {
    const ok = await copyText(projectDir);
    toast(ok ? 'Copied the project folder path' : 'Could not reach the clipboard', { tone: ok ? 'ok' : 'error', detail: projectDir, key: 'copy' });
  };
  return (
    <header className="top">
      <div className="top-title strong">{section?.label}</div>
      <button type="button" className="top-search" onClick={openPalette} aria-label="Search or jump to anything (Ctrl K)">
        <Icon name="Search" /><span className="top-search-text">Search or jump to…</span><Kbd>Ctrl K</Kbd>
      </button>
      <QuickCapture />
      <BranchSelector />
      <FocusControl />
      <ConnectionDot />
      <ScaleControl />
      <IconButton icon="FolderOpen" label="Copy project folder path" disabled={!projectDir} onClick={() => { void copyPath(); }} />
      <IconButton icon={theme === 'dark' ? 'Sun' : 'Moon'} label={theme === 'dark' ? 'Light theme' : 'Dark theme'} onClick={toggleTheme} />
    </header>
  );
}
