// Copy one entry as Markdown from anywhere in the app.

import { isVisible, useBadger } from '../../lib/store.ts';
import { asString, copyText, errorText } from '../../lib/util.ts';
import { toast } from '../../lib/toast.ts';
import { buildExport, DEFAULT_SETTINGS, today } from './build.ts';

/** Copies the entry in full, with entries up to `depth` steps away in short form, and says so in a toast. */
export async function exportEntryToClipboard(id: string, depth = 1): Promise<void> {
  const { index, project, activeBranch } = useBadger.getState();
  const e = index.byId.get(id);
  if (!e) { toast('That entry no longer exists', { tone: 'error' }); return; }
  try {
    const text = buildExport({
      ids: [id], index, project, activeBranch, day: today(),
      settings: { ...DEFAULT_SETTINGS, depth: depth >= 2 ? 2 : depth >= 1 ? 1 : 0, includeProject: false, branchOnly: isVisible(e) },
    });
    const ok = await copyText(text);
    toast(ok ? 'Copied to clipboard' : 'Could not copy to the clipboard', { tone: ok ? 'ok' : 'error', detail: ok ? `${asString(e.name) || id}, with the entries it is connected to.` : undefined, key: 'copy' });
  } catch (err) {
    toast('Could not export the entry', { tone: 'error', detail: errorText(err) });
  }
}
