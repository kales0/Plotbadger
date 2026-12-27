import { useGlobalPref } from '../lib/prefs.ts';
import { hrefFor, useRoute } from '../lib/router.ts';
import { switchProject, useBadger } from '../lib/store.ts';
import { asString, cx } from '../lib/util.ts';
import { IconButton } from '../ui/Button.tsx';
import { Badge } from '../ui/Chip.tsx';
import { Icon } from '../ui/Icon.tsx';
import { Menu } from '../ui/Popover.tsx';
import type { MenuItem } from '../ui/Popover.tsx';
import { tipProps } from '../ui/Tooltip.tsx';
import { findView, SECTIONS } from '../views/registry.tsx';
import type { SectionDef } from '../views/registry.tsx';
import { AgentPresence } from './AgentPresence.tsx';
import { useRecordAgents } from './agentFeed.ts';
import { openNewProject } from './NewProject.tsx';
import { ProjectIcon } from './ProjectIcon.tsx';
import { NO_ALERTS, problemText, reviewText, useAlertCounts, useSectionEntry } from './sections.ts';

function ProjectSwitcher({ narrow }: { narrow: boolean }) {
  const projects = useBadger((s) => s.projects);
  const slug = useBadger((s) => s.slug);
  const title = useBadger((s) => s.project.title);
  const icon = useBadger((s) => s.project.icon);
  const items: MenuItem[] = [
    { heading: 'Projects' },
    ...projects.map((p): MenuItem => ({ label: <span className="nav-pick"><ProjectIcon slug={p.slug} icon={p.slug === slug ? icon : p.icon} name={p.title || p.slug} size="sm" /><span className="truncate">{p.title || p.slug}</span></span>, checked: p.slug === slug, onSelect: () => switchProject(p.slug) })),
    'divider',
    { label: 'New project…', icon: 'FolderPlus', onSelect: openNewProject },
  ];
  const name = asString(title) || slug;
  return (
    <Menu
      label="Switch project" width="16rem" items={items}
      trigger={(p) => (
        <button type="button" className="nav-project" aria-label={`Project: ${name}. Switch project`} {...(narrow ? tipProps(name) : {})} {...p}>
          <ProjectIcon slug={slug} icon={icon} name={name} />
          {!narrow && <><span className="strong truncate grow">{name}</span><Icon name="ChevronDown" size="sm" className="faint" /></>}
        </button>
      )}
    />
  );
}

/** Unreviewed changes and problems, on the Review section. */
function Alerts({ review, problems, narrow }: { review: number; problems: number; narrow: boolean }) {
  if (narrow) {
    return <>{review > 0 && <span className="nav-pip" data-hue="butter" />}{problems > 0 && <span className="nav-pip is-low" data-hue="coral" />}</>;
  }
  return (
    <>
      {review > 0 && <span className="nav-alert" {...tipProps(reviewText(review))}><Badge hue="butter">{review}</Badge></span>}
      {problems > 0 && <span className="nav-alert" {...tipProps(problemText(problems))}><Badge hue="coral">{problems}</Badge></span>}
    </>
  );
}

function SectionItem({ section, to, active, narrow }: { section: SectionDef; to: string; active: boolean; narrow: boolean }) {
  const counts = useAlertCounts();
  const { review, problems } = section.id === 'review' ? counts : NO_ALERTS;
  const full = [section.label, review > 0 && reviewText(review), problems > 0 && problemText(problems)].filter(Boolean).join(', ');
  return (
    <a className={cx('nav-item', active && 'is-active')} href={hrefFor(to)} data-hue={section.hue} aria-current={active ? 'true' : undefined} aria-label={full} {...(narrow ? tipProps(full) : {})}>
      <Icon name={section.icon} size="lg" className="nav-icon" />
      {!narrow && <span className="truncate grow">{section.label}</span>}
      <Alerts review={review} problems={problems} narrow={narrow} />
    </a>
  );
}

export function Sidebar() {
  useRecordAgents();
  const [narrow, setNarrow] = useGlobalPref('sidebar.narrow', false);
  const route = useRoute();
  const current = findView(route.view, route.arg)?.section;
  const entry = useSectionEntry();
  return (
    <nav className={cx('nav', narrow && 'is-narrow')} aria-label="Main">
      <div className="nav-top"><ProjectSwitcher narrow={narrow} /></div>
      <div className="nav-scroll">
        {SECTIONS.map((s) => <SectionItem key={s.id} section={s} to={entry(s)} active={s.id === current} narrow={narrow} />)}
      </div>
      <div className="nav-foot">
        {/* While an agent is working on this project: two lines above the mascot, or a dot on it when collapsed. */}
        {!narrow && <AgentPresence narrow={false} />}
        <div className="nav-bottom">
          <span className="nav-brand"><img className="nav-logo" src="/hat-128.png" alt="Plotbadger" />{narrow && <AgentPresence narrow />}</span>
          <IconButton icon={narrow ? 'PanelLeftOpen' : 'PanelLeftClose'} label={narrow ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setNarrow(!narrow)} />
        </div>
      </div>
    </nav>
  );
}
