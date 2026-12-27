// Where a click on another entry's name goes. An entry that is open on a page answers it itself: it opens that
// entry among its own connections. The side panel answers it too, so that what is read there stays there.
// Anywhere else nothing is set, and the name leads to the entry on its own page.

import { createContext, useContext } from 'react';
import { showEntry } from '../lib/home.ts';

export type PickEntry = (id: string) => void;

export const PickContext = createContext<PickEntry | null>(null);

/** What a click on an entry's name does here, or null where it goes to the entry's own page. */
export const usePick = (): PickEntry | null => useContext(PickContext);

/** The same, never empty: for a name, chip, card or node that has no handler of its own. */
export const useOpenEntry = (): PickEntry => useContext(PickContext) ?? showEntry;
