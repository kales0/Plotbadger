// Choosing the story focus from inside a view, and reacting when it has changed (lib/focus.ts holds the focus itself).

import { useEffect, useRef } from 'react';
import { setFocusTarget, useFocusTarget, useStoryFocus } from '../lib/focus.ts';
import type { FocusTarget, StoryFocus } from '../lib/focus.ts';
import { getPref, setPref } from '../lib/prefs.ts';
import { useRoute } from '../lib/router.ts';
import { IconButton } from '../ui/index.ts';

type Kind = NonNullable<FocusTarget>['kind'];

/** The act in focus; '' when the focus is a beat or the whole story. */
export function useFocusedAct(): string {
  const target = useFocusTarget();
  const { active } = useStoryFocus();
  return active && target?.kind === 'act' ? target.id : '';
}

/** "Focus on this act" / "Clear focus" beside the thing itself. */
export function FocusButton({ kind, id, className }: { kind: Kind; id: string; className?: string }) {
  const target = useFocusTarget();
  const { active } = useStoryFocus();
  const on = active && target?.kind === kind && target.id === id;
  return <IconButton size="sm" icon="Target" className={className} active={on} label={on ? 'Clear focus' : `Focus on this ${kind}`} onClick={() => setFocusTarget(on ? null : { kind, id })} />;
}

/**
 * Runs once for every focus she picks, also when she picked it on another page since `page` was last open
 * (`arrived` is true then). Coming back to a page with the same focus leaves it as she left it.
 * Return false when nothing could be done yet: it is tried again next time.
 */
export function useFocusChange(page: string, run: (focus: StoryFocus, kind: Kind, arrived: boolean) => boolean): void {
  const target = useFocusTarget();
  const focus = useStoryFocus();
  const { slug } = useRoute();
  const key = target ? `${target.kind}:${target.id}` : '';
  const latest = useRef({ focus, kind: target?.kind, run });
  latest.current = { focus, kind: target?.kind, run };
  const arrived = useRef(true);
  useEffect(() => {
    const first = arrived.current;
    arrived.current = false;
    const seen = `focus.seen.${page}`;
    const now = latest.current;
    if (!now.kind) { if (getPref(seen, '')) setPref(seen, undefined); return; }
    if (!now.focus.active || getPref(seen, '') === key) return;
    if (now.run(now.focus, now.kind, first)) setPref(seen, key);
  }, [page, slug, key, focus.active]);
}
