// The tabs of the outline: everything, one act, or what is in no act. No React in here.

import type { Dragged, Drop } from './staging.ts';

export const ALL = 'all';
export const NOWHERE = 'nowhere';
const ACT = 'act:';

export const tabOfAct = (act: string): string => ACT + act;
/** The act a tab shows. Undefined for the other two. */
export const actOfTab = (tab: string): string | undefined => (tab.startsWith(ACT) ? tab.slice(ACT.length) : undefined);

/** What letting go over a tab does: to the end of that act, or out of every act. Null when it cannot go there. */
export function dropOnTab(item: Dragged, tab: string): Drop | null {
  if (tab === NOWHERE) return item.kind === 'loose' && item.from !== null ? { kind: 'loose', to: { act: null } } : null;
  const act = actOfTab(tab);
  if (act === undefined) return null;
  return item.kind === 'beat' ? { kind: 'beat', spot: { act, parent: null } } : { kind: 'loose', to: { act } };
}
