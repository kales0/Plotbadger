// The full view of one entry (?sel=). It slides up over the page and takes all of its room, so an entry with a lot
// to it can be read laid out wide. Back returns to the entry she came from inside the view, or to the page behind it;
// Close always returns to the page.

import { useRef } from 'react';
import { EntityEditor } from '../entity/EntityEditor.tsx';
import { PickContext } from '../entity/inPlace.ts';
import { OnPage } from '../lib/changes.ts';
import { useEscape } from '../lib/overlay.ts';
import { backEntity, closeEntity, openEntity, useRoute } from '../lib/router.ts';
import { useBadger } from '../lib/store.ts';
import { asString } from '../lib/util.ts';
import { Button, IconButton } from '../ui/Button.tsx';
import { ErrorBoundary } from '../ui/Feedback.tsx';

/** First Escape leaves the field being edited, the next one closes the view. */
function onEscape() {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest('.drawer') && el.matches('input, textarea, select')) el.blur();
  else closeEntity();
}

/** The entries read one after the other without leaving the view, oldest first. Going back to one drops what came after it. */
function useTrail(sel: string | undefined): string[] {
  const trail = useRef<string[]>([]);
  if (!sel) trail.current = [];
  else if (trail.current[trail.current.length - 1] !== sel) {
    const at = trail.current.lastIndexOf(sel);
    trail.current = at >= 0 ? trail.current.slice(0, at + 1) : [...trail.current, sel];
  }
  return trail.current;
}

export function DetailDrawer() {
  const { sel } = useRoute();
  const trail = useTrail(sel);
  const before = trail[trail.length - 2];
  const beforeName = useBadger((s) => (before ? asString(s.entities[before]?.name) : ''));
  useEscape(!!sel, onEscape);
  if (!sel) return null;
  return (
    <aside className="drawer" aria-label="Entry">
      <div className="drawer-scroll" key={sel}>
        {/* A name inside the view shows that entry in the view: she is reading here already. */}
        <OnPage value={false}><PickContext.Provider value={openEntity}><ErrorBoundary label="This entry" resetKey={sel}>
          <EntityEditor
            id={sel}
            headerLead={<Button size="sm" variant="ghost" icon="ArrowLeft" className="drawer-back" onClick={() => backEntity(before)}>{beforeName ? `Back to ${beforeName}` : 'Back'}</Button>}
            headerExtra={<IconButton icon="X" label="Close (Esc)" onClick={closeEntity} />}
          />
        </ErrorBoundary></PickContext.Provider></OnPage>
      </div>
    </aside>
  );
}
