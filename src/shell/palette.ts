import { create } from 'zustand';

export const usePalette = create<{ open: boolean }>(() => ({ open: false }));
/** Open the Ctrl+K command palette. */
export const openPalette = (): void => usePalette.setState({ open: true });
export const closePalette = (): void => usePalette.setState({ open: false });
export const togglePalette = (): void => usePalette.setState((s) => ({ open: !s.open }));
