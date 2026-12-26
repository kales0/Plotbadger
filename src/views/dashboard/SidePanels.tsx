// The narrow column of the dashboard: what agents changed, what the checks found, and the latest activity.

import { useMemo } from 'react';
import type { ReactNode } from 'react';
import type { ActivityEntry, ReviewMark } from '../../../shared/types.ts';
import { collectionOfId } from '../../../shared/schema.ts';
import { AuthorBadge, EntityActions, EntityChip, fieldLabel } from '../../entity/index.ts';
import { useNow } from '../../lib/hooks.ts';
import { navigate } from '../../lib/router.ts';
import { useBadger } from '../../lib/store.ts';
import { asString, asStrings, fullDate, timeAgo } from '../../lib/util.ts';
import { Badge, Button, Chip, Icon, Section } from '../../ui/index.ts';
import { ruleTitle, SEVERITIES, severityOf, useHidden, useIssues } from '../checks/model.ts';
import type { Severity } from '../checks/model.ts';

const REVIEW_VERB: Record<ReviewMark['kind'], string> = { created: 'added', updated: 'changed', deleted: 'deleted' };
const VERB: Record<ActivityEntry['op'], string> = { create: 'added', update: 'changed', delete: 'deleted', restore: 'restored', project: 'changed' };

/** "who did what to which entry", with the time at the right edge. */
function FeedRow({ id, by, verb, at, now, target, detail }: { /** The entry, while it exists. */ id?: string; by: string; verb: string; at: string; now: number; target: ReactNode; detail?: string }) {
  return (
    <li className="dash-feed-row">
      <div className="row wrap gap-1 grow">
        <AuthorBadge by={by} /><span className="meta">{verb}</span>{target}
        {detail && <span className="meta dash-feed-detail">{detail}</span>}
      </div>
      {id && <EntityActions id={id} className="ent-quiet is-over is-top" />}
      <time className="meta" dateTime={at} title={fullDate(at)}>{timeAgo(at, now)}</time>
    </li>
  );
}

const fieldNames = (id: string, fields: unknown): string => {
  const names = [...new Set(asStrings(fields).map((f) => fieldLabel(collectionOfId(id)?.key, f)))];
  return names.length > 3 ? `${names.slice(0, 3).join(', ')} +${names.length - 3}` : names.join(', ');
};

export function ReviewPanel() {
  const review = useBadger((s) => s.review);
  const now = useNow();
  const marks = useMemo(() => Object.values(review).sort((a, b) => (asString(a.at) < asString(b.at) ? 1 : -1)), [review]);
  if (!marks.length) return null;
  return (
    <Section title="Unreviewed changes" icon="Inbox" hue="butter" count={marks.length} actions={<Button size="sm" variant="ghost" onClick={() => navigate('review')}>Review all</Button>}>
      <ul className="dash-feed">
        {marks.slice(0, 5).map((m) => (
          <FeedRow
            key={m.id} id={m.kind === 'deleted' ? undefined : m.id} by={m.by} verb={REVIEW_VERB[m.kind] ?? 'changed'} at={m.at} now={now}
            target={m.kind === 'deleted' ? <Chip outline icon="Trash2">{asString(m.baseline?.name) || m.id}</Chip> : <EntityChip id={m.id} />}
            detail={m.kind === 'updated' ? fieldNames(m.id, m.fields) : undefined}
          />
        ))}
      </ul>
    </Section>
  );
}

export function ProblemsPanel() {
  const files = useBadger((s) => s.problems.length);
  const { issues } = useIssues();
  const { isHidden } = useHidden();
  const open = useMemo(() => issues.filter((i) => i.visibleInBranch && !isHidden(i)), [issues, isHidden]);
  const rules = useMemo(() => {
    const map = new Map<string, { severity: Severity; n: number }>();
    for (const i of open) { const r = map.get(i.code); if (r) r.n++; else map.set(i.code, { severity: i.severity, n: 1 }); }
    return [...map].slice(0, files ? 4 : 5);
  }, [open, files]);
  if (!open.length && !files) return null;
  const count = (s: Severity) => open.filter((i) => i.severity === s).length + (s === 'error' ? files : 0);
  return (
    <Section
      title="Problems" icon="ShieldCheck" hue="coral"
      actions={(
        <>
          {SEVERITIES.filter((s) => count(s.value)).map((s) => <Badge key={s.value} hue={s.hue}>{count(s.value)} {count(s.value) === 1 ? s.one : s.many}</Badge>)}
          <Button size="sm" variant="ghost" onClick={() => navigate('checks')}>See all</Button>
        </>
      )}
    >
      <ul className="dash-feed">
        {files > 0 && <ProblemRow severity="error" title="Files that could not be read" n={files} onClick={() => navigate('checks')} />}
        {rules.map(([code, r]) => <ProblemRow key={code} severity={r.severity} title={ruleTitle(code)} n={r.n} onClick={() => navigate('checks', undefined, { rule: code })} />)}
      </ul>
    </Section>
  );
}

function ProblemRow({ severity, title, n, onClick }: { severity: Severity; title: string; n: number; onClick: () => void }) {
  const s = severityOf(severity);
  return (
    <li>
      <button type="button" className="dash-feed-row dash-problem" onClick={onClick}>
        <span className="hue-ink" data-hue={s.hue} role="img" aria-label={s.one}><Icon name={s.icon} /></span>
        <span className="grow">{title}</span><span className="meta">{n}</span>
      </button>
    </li>
  );
}

export function RecentPanel() {
  const activity = useBadger((s) => s.activity);
  const alive = useBadger((s) => s.entities);
  const now = useNow();
  const recent = useMemo(() => {
    const out: ActivityEntry[] = [];
    for (const a of activity) {
      // Autosave writes several times while someone types: one line for a run of the same edit.
      const prev = out[out.length - 1];
      if (prev && prev.id === a.id && prev.by === a.by && prev.op === a.op) continue;
      out.push(a);
      if (out.length === 12) break;
    }
    return out;
  }, [activity]);
  if (!recent.length) return null;
  return (
    <Section title="Recently changed" icon="Activity" hue="sky" actions={<Button size="sm" variant="ghost" onClick={() => navigate('activity')}>All activity</Button>}>
      <ul className="dash-feed">
        {recent.map((a) => (
          <FeedRow
            key={a.entryId} id={alive[a.id] ? a.id : undefined} by={a.by} verb={VERB[a.op] ?? a.op} at={a.at} now={now}
            target={a.op === 'project'
              ? <Chip hue="peach" icon="BookMarked" onClick={() => navigate('project')}>Project bible</Chip>
              : alive[a.id] ? <EntityChip id={a.id} /> : <Chip outline icon="Trash2">{asString(a.name) || a.id}</Chip>}
          />
        ))}
      </ul>
    </Section>
  );
}
