// Where a click on another entry's name goes. An entry that is open on a page answers it itself: it opens that
// entry among its own connections. Anywhere else nothing is set, and the name opens the side panel.

import { createContext, useContext } from 'react';

export type PickEntry = (id: string) => void;

export const PickContext = createContext<PickEntry | null>(null);

/** What a click on an entry's name does here, or null where it opens the side panel. */
export const usePick = (): PickEntry | null => useContext(PickContext);
