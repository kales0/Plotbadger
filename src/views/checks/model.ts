// The consistency report as the client uses it: issues with stable keys, plus what the author chose to hide.

import { useMemo } from 'react';
import type { CheckIssue, CollectionKey, Entity, Hue } from '../../../shared/types.ts';
import { CHECK_RULES, runChecks } from '../../../shared/checks.ts';
import type { CheckCode } from '../../../shared/checks.ts';
import { collectionOfId } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import type { BadgerIndex } from '../../../shared/graph.ts';
import { simulatePlaythrough } from '../../../shared/playthrough.ts';
import type { PlayFinding } from '../../../shared/playthrough.ts';
import { usePref } from '../../lib/prefs.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { asString, asStrings, errorText } from '../../lib/util.ts';

export type Severity = CheckIssue['severity'];

export const SEVERITIES: { value: Severity; one: string; many: string; icon: string; hue: Hue }[] = [
  { value: 'error', one: 'error', many: 'errors', icon: 'CircleX', hue: 'coral' },
  { value: 'warn', one: 'warning', many: 'warnings', icon: 'TriangleAlert', hue: 'butter' },
  { value: 'info', one: 'note', many: 'notes', icon: 'Info', hue: 'sky' },
];

export const severityOf = (value: Severity) => SEVERITIES.find((s) => s.value === value) ?? SEVERITIES[0];

export interface Issue extends CheckIssue {
  /** Identifies the same issue after a re-run or a rename, so that it can stay ignored. */
  key: string;
  collection?: CollectionKey;
  visibleInBranch: boolean;
}

/** Findings of the playthrough simulation, listed after the rules in shared/checks.ts. */
const PLAY_RULES = {
  'play-blocker': 'The story cannot get past this beat',
  'play-never': 'Can never be reached in play',
};

interface Found extends CheckIssue { detail?: string }

const NEVER: Record<PlayFinding['kind'], string> = { item: 'obtained', clue: 'found', puzzle: 'solved', location: 'visited', exchange: 'said' };

function playIssues(index: BadgerIndex, activeBranch: string | null): Found[] {
  const name = (id: string) => `"${asString(index.byId.get(id)?.name) || id}"`;
  const play = simulatePlaythrough(index, activeBranch);
  const blocked = play.beats.flatMap(({ beat, blockers }) => blockers.map((b): Found => ({
    severity: 'error', code: 'play-blocker', title: PLAY_RULES['play-blocker'], ids: [beat.id, b.id],
    message: `${name(beat.id)} cannot be passed: ${name(b.id)} ${b.reason ?? 'is missing'}`,
  })));
  const never = play.never.map((n): Found => ({
    severity: 'warn', code: 'play-never', title: PLAY_RULES['play-never'], ids: [n.id], detail: n.exchange === undefined ? undefined : String(n.exchange),
    message: `${n.kind === 'exchange' ? `In ${name(n.id)}, ${n.label ? `"${n.label}"` : 'an exchange'}` : name(n.id)} can never be ${NEVER[n.kind]}: it ${n.reason}`,
  }));
  return [...blocked, ...never];
}

const severityRank = (s: Severity): number => SEVERITIES.findIndex((x) => x.value === s);

/** One entry can break the same rule in several fields; the field is only named in the message. */
function fieldIn(issue: CheckIssue): string {
  if (issue.code === 'unknown-option') return / has "([\w.]+)" set to "/.exec(issue.message)?.[1] ?? '';
  if (!/^(broken-ref|broken-mention|wrong-ref-type|cut-ref)$/.test(issue.code)) return '';
  return [...issue.message.matchAll(/ in "([\w.]+)"/g)].at(-1)?.[1] ?? '';
}

function withKeys(found: Found[], byId: Map<string, Entity>, visible: (e: Entity) => boolean): Issue[] {
  const seen = new Map<string, number>();
  return found.map((issue) => {
    const base = [issue.code, ...issue.ids, issue.detail ?? fieldIn(issue)].join('|');
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    const primary = byId.get(issue.ids[0]);
    return {
      ...issue,
      key: n > 1 ? `${base}#${n}` : base,
      collection: primary?.type ?? collectionOfId(issue.ids[0] ?? '')?.key,
      visibleInBranch: !primary || visible(primary),
    };
  });
}

/** Every issue in the project, recomputed whenever an entry changes. `failed` is set if the checks could not run. */
export function useIssues(): { issues: Issue[]; failed?: string } {
  const entities = useBadger((s) => s.entities);
  const project = useBadger((s) => s.project);
  const activeBranch = useBadger((s) => s.activeBranch);
  const index = useIndex();
  const run = useMemo(() => {
    const found: Found[] = [];
    let failed: string | undefined;
    // Two independent reports: if one trips over odd data, the other is still shown.
    for (const report of [() => runChecks(Object.values(entities), project, index), () => playIssues(index, activeBranch)]) {
      try { found.push(...report()); } catch (e) { failed = errorText(e); }
    }
    return { found: found.sort((a, b) => severityRank(a.severity) - severityRank(b.severity)), failed };
  }, [entities, project, index, activeBranch]);
  return useMemo(
    () => ({ issues: withKeys(run.found, index.byId, (e) => inBranch(e, activeBranch, index)), failed: run.failed }),
    [run, index, activeBranch],
  );
}

const NONE: string[] = [];

/** Rules and single issues the author does not want to see. Remembered per project in this browser. */
export function useHidden() {
  const [savedRules, setRules] = usePref<string[]>('checks.hiddenRules', NONE);
  const [savedIgnored, setIgnored] = usePref<string[]>('checks.ignored', NONE);
  return useMemo(() => {
    const rules = asStrings(savedRules);
    const ignored = asStrings(savedIgnored);
    const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);
    return {
      ruleHidden: (code: string) => rules.includes(code),
      ignored: (key: string) => ignored.includes(key),
      isHidden: (i: Issue) => rules.includes(i.code) || ignored.includes(i.key),
      toggleRule: (code: string) => setRules(flip(rules, code)),
      toggleIgnored: (key: string) => setIgnored(flip(ignored, key)),
    };
  }, [savedRules, savedIgnored, setRules, setIgnored]);
}

export const ruleTitle = (code: string): string => CHECK_RULES[code as CheckCode]?.[1] ?? PLAY_RULES[code as keyof typeof PLAY_RULES] ?? code;
const RULE_ORDER = [...Object.keys(CHECK_RULES), ...Object.keys(PLAY_RULES)];
export const ruleRank = (code: string): number => { const i = RULE_ORDER.indexOf(code); return i < 0 ? RULE_ORDER.length : i; };
