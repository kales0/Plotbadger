// The feeds of the dashboard's side column: the sessions of work that wait for review, what the checks found, and
// what was changed lately and is not waiting for review.

import { useMemo } from 'react';
import type { ActivityEntry, Entity } from '../../../shared/types.ts';
import { COLLECTION_BY_KEY } from '../../../shared/schema.ts';
import { AuthorBadge, EntityActions, EntityChip } from '../../entity/index.ts';
import { useNow } from '../../lib/hooks.ts';
import { navigate } from '../../lib/router.ts';
import { useBadger } from '../../lib/store.ts';
import { asString, fullDate, plural, timeAgo } from '../../lib/util.ts';
import { Badge, Button, Chip, Icon, Section } from '../../ui/index.ts';
import { groupLog, typeOf, verbOf, VERBS } from '../activity/log.ts';
import type { Burst, Day, Verb } from '../activity/log.ts';
import { ruleTitle, SEVERITIES, severityOf, useHidden, useIssues } from '../checks/model.ts';
import type { Severity } from '../checks/model.ts';
import { digest, groupQueue } from '../review/groups.ts';
import type { QueueGroup } from '../review/groups.ts';
import { buildQueue } from '../review/queue.ts';
import type { ChangeKind, QueueItem } from '../review/queue.ts';

/** Lines on show in each of the two feeds. */
const SESSIONS = 5;
const BURSTS = 6;
const REVIEW_VERB: Record<ChangeKind, string> = { created: 'Added', updated: 'Changed', deleted: 'Deleted' };

/** The Review page at this session. It reads the key from the address for that visit only, so nothing she chose there is changed. */
const openSession = (key: string): void => navigate('review', undefined, { session: key });

/** The one entry of a session that changed nothing else. */
function Changed({ item }: { item: QueueItem }) {
  if (item.kind !== 'deleted') return <EntityChip id={item.id} />;
  const def = item.type ? COLLECTION_BY_KEY[item.type] : undefined;
  return <Chip outline hue={def?.hue} icon="Trash2">{item.name}</Chip>;
}

/**
 * One session of work, read top down: first what was done, as a sentence, then quietly who did it, when, and what
 * they said they were doing. A single change names its entry and says what changed in it.
 */
function SessionRow({ group, now }: { group: QueueGroup; now: number }) {
  const [newest] = group.items;
  const one = group.items.length === 1 ? newest : undefined;
  return (
    <li className="dash-feed-row dash-session">
      <div className="dash-session-text">
        <div className="row wrap gap-1 dash-session-said">
          <button type="button" className="dash-session-go" onClick={() => openSession(group.key)}>
            {one ? REVIEW_VERB[one.kind] ?? 'Changed' : digest(group.items)}
          </button>
          {one && <Changed item={one} />}
        </div>
        {one && one.kind === 'updated' && one.gist && <p className="dash-session-what clamp-2">{one.gist}</p>}
        <p className="meta row wrap gap-1 dash-session-by">
          <AuthorBadge by={group.by ?? newest.by} />
          <time dateTime={newest.at} title={fullDate(newest.at)}>{timeAgo(newest.at, now)}</time>
          {newest.task && <span className="dash-session-task">{newest.task}</span>}
        </p>
      </div>
      {one && one.kind !== 'deleted' && <EntityActions id={one.id} className="ent-quiet is-over is-top" />}
    </li>
  );
}

export function ReviewPanel() {
  const review = useBadger((s) => s.review);
  const entities = useBadger((s) => s.entities);
  const now = useNow();
  const queue = useMemo(() => buildQueue(review, entities as Record<string, Entity>), [review, entities]);
  // The time only words the name of a session without a task, which is not shown here.
  const sessions = useMemo(() => groupQueue(queue, 'session', Date.now()), [queue]);
  if (!queue.length) return null;
  const earlier = sessions.slice(SESSIONS);
  return (
    <Section title="Unreviewed changes" icon="Inbox" hue="butter" count={queue.length} actions={<Button size="sm" variant="ghost" onClick={() => navigate('review')}>Review all</Button>}>
      <ul className="dash-feed">
        {sessions.slice(0, SESSIONS).map((g) => <SessionRow key={g.key} group={g} now={now} />)}
        {earlier.length > 0 && (
          <li>
            {/* Review may be grouped some other way, which shows no sessions: this goes to the first of the ones counted here. */}
            <button type="button" className="dash-feed-row dash-burst" onClick={() => openSession(earlier[0].key)}>
              <span className="meta">{plural(earlier.reduce((n, g) => n + g.items.length, 0), 'more change')} in {plural(earlier.length, 'earlier session')}</span>
            </button>
          </li>
        )}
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

/** What an activity entry was done to: the project bible or one entry. */
const subjectKey = (a: ActivityEntry): string => (typeOf(a) === 'project' ? 'project' : a.id);

/** What a burst of work was done to, when that was one thing only. */
function subjectOf(entries: ActivityEntry[]): ActivityEntry | undefined {
  const [first] = entries;
  return entries.every((a) => subjectKey(a) === subjectKey(first)) ? first : undefined;
}

/** A line of the list: a burst, with the day it is on. Entries newest first. */
interface Line extends Burst { day: string }

/**
 * The bursts as lines in which one author names an entry once. A burst about a single entry joins the line of the
 * same author that already names that entry, or a burst of theirs on the same day that includes it; and a burst
 * takes in the lines above it that name one of its entries. So "changed 3 entries" is not followed by a line for
 * one of the three, and an entry that was created and later removed is one line.
 */
function foldBursts(days: Day[]): Line[] {
  const lines: Line[] = [];
  const named = (l: Line): string | undefined => { const one = subjectOf(l.entries); return one && subjectKey(one); };
  for (const day of days) for (const b of day.bursts) {
    const has = (id: string | undefined): boolean => b.entries.some((a) => subjectKey(a) === id);
    const id = named({ ...b, day: day.key });
    if (id) {
      const at = lines.findIndex((l) => l.by === b.by && (named(l) ? named(l) === id : l.day === day.key && l.entries.some((a) => subjectKey(a) === id)));
      if (at >= 0) { lines[at] = { ...lines[at], entries: [...lines[at].entries, ...b.entries] }; continue; }
    } else {
      const above = lines.filter((l) => l.by === b.by && l.day === day.key && has(named(l)));
      if (above.length) {
        // The line stays where the newest of them stood, and keeps its key.
        lines[lines.indexOf(above[0])] = { ...above[0], entries: [...above.flatMap((l) => l.entries), ...b.entries] };
        for (const l of above.slice(1)) lines.splice(lines.indexOf(l), 1);
        continue;
      }
    }
    lines.push({ ...b, day: day.key });
  }
  return lines;
}

/** What a line says was done to an entry. One made and removed again within the line is said as that, not as one of each. */
type Told = Verb | 'created and removed';
const TOLD: Told[] = [...VERBS.map((v) => v.value), 'created and removed'];

/**
 * "created 4 entries, changed 9", with each entry counted once, so that the numbers add up to the entries the line
 * is about. An entry made in the line counts as created whatever else was done to it, or as created and removed when
 * it is gone again; any other entry counts by the last thing done to it. Entries newest first.
 */
function countOnce(entries: ActivityEntry[]): string {
  const said = new Map<string, Told>();
  let project = false;
  for (const a of entries) {
    if (typeOf(a) === 'project') { project = true; continue; }
    const last = said.get(a.id);
    if (!last) said.set(a.id, verbOf(a));
    else if (a.op === 'create') said.set(a.id, last === 'removed' || last === 'created and removed' ? 'created and removed' : 'created');
  }
  const counted = TOLD.map((what) => ({ what, n: [...said.values()].filter((t) => t === what).length })).filter((x) => x.n);
  const told = counted.map((x, i) => `${x.what} ${i === 0 ? plural(x.n, 'entry', 'entries') : x.n}`);
  if (project) told.push('changed the project bible');
  return told.join(', ');
}

/** One line of work: one entry by name, several as "created 4 entries, changed 9". */
function BurstRow({ burst, now }: { burst: Burst; now: number }) {
  const { entries, by } = burst;
  const [newest] = entries;
  const one = subjectOf(entries);
  const alive = useBadger((s) => !!one && !!s.entities[one.id]);
  const time = <time className="meta" dateTime={newest.at} title={fullDate(newest.at)}>{timeAgo(newest.at, now)}</time>;
  if (!one) {
    return (
      <li>
        <button type="button" className="dash-feed-row dash-burst" onClick={() => navigate('activity')}>
          <span className="row wrap gap-1 grow"><AuthorBadge by={by} /><span className="meta">{countOnce(entries)}</span></span>
          {time}
        </button>
      </li>
    );
  }
  const type = typeOf(one);
  const def = type && type !== 'project' ? COLLECTION_BY_KEY[type] : undefined;
  // Made and gone again: both are said, so it does not read as a loss. Made and worked on the same day: it is new.
  // Made on an earlier day, the line is about what was done to it since.
  const made = entries.find((a) => a.op === 'create');
  const sameDay = !!made && new Date(made.at).toDateString() === new Date(newest.at).toDateString();
  const verb = made && newest.op === 'delete' ? 'created and removed' : sameDay ? 'created' : verbOf(newest);
  return (
    <li className="dash-feed-row">
      <div className="row wrap gap-1 grow">
        <AuthorBadge by={by} /><span className="meta">{verb}</span>
        {type === 'project' ? <Chip hue="peach" icon="BookMarked" onClick={() => navigate('project')}>Project bible</Chip>
          : alive ? <EntityChip id={one.id} /> : <Chip outline hue={def?.hue} icon="Trash2">{asString(one.name) || one.id}</Chip>}
      </div>
      {alive && <EntityActions id={one.id} className="ent-quiet is-over is-top" />}
      {time}
    </li>
  );
}

export function RecentPanel() {
  const activity = useBadger((s) => s.activity);
  const review = useBadger((s) => s.review);
  const now = useNow();
  // Midnight moves the days apart; other ticks of the clock must not group the log again.
  const today = new Date(now).toDateString();
  const lines = useMemo(() => {
    // What still waits for review is in the panel above this one.
    const seen = activity.filter((a) => typeOf(a) === 'project' || !review[a.id]);
    return foldBursts(groupLog(seen, Date.parse(today))).slice(0, BURSTS);
  }, [activity, review, today]);
  if (!lines.length) return null;
  return (
    <Section title="Recently changed" icon="Activity" hue="sky" actions={<Button size="sm" variant="ghost" onClick={() => navigate('activity')}>All activity</Button>}>
      <ul className="dash-feed">
        {lines.map((l) => <BurstRow key={l.key} burst={l} now={now} />)}
      </ul>
    </Section>
  );
}
