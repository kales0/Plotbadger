// What cards, lines, bands and the dock under the canvas can ask the view to do.

import { createContext, useContext } from 'react';
import type { Line } from './model.ts';

export interface FlowActions {
  /** Show the moments inside a beat ('' = back to the whole story), optionally with one selected. */
  enter(id: string, select?: string): void;
  /** Select a beat and bring it into view, going to the level it is on. */
  goTo(id: string): void;
  addAfter(id: string): void;
  addInside(id: string): void;
  /** New beat at the end of an act ('' = no act). */
  addToAct(act: string): void;
  addAct(): void;
  /** New beat (or a gap, straight away) in the middle of a line. */
  insert(line: Line, gap: boolean): void;
  reverse(line: Line): void;
  remove(ids: string[]): void;
}

const Ctx = createContext<FlowActions | null>(null);
export const FlowActionsProvider = Ctx.Provider;

export function useFlowActions(): FlowActions {
  const actions = useContext(Ctx);
  if (!actions) throw new Error('useFlowActions outside the story flow');
  return actions;
}
