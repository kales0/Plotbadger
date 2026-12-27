import { useState } from 'react';
import { EntityEditor } from '../entity/EntityEditor.tsx';
import { PickContext } from '../entity/inPlace.ts';
import { OnPage } from '../lib/changes.ts';
import { useEscape } from '../lib/overlay.ts';
import { useGlobalPref } from '../lib/prefs.ts';
import { closeEntity, openEntity, useRoute } from '../lib/router.ts';
import { cx } from '../lib/util.ts';
import { IconButton } from '../ui/Button.tsx';
import { ErrorBoundary } from '../ui/Feedback.tsx';
import { ResizeHandle } from '../ui/Layout.tsx';

const DEFAULT_WIDTH = 34; // rem, same as --drawer-w

/** First Escape leaves the field being edited, the next one closes the drawer. */
function onEscape() {
  const el = document.activeElement;
  if (el instanceof HTMLElement && el.closest('.drawer') && el.matches('input, textarea, select')) el.blur();
  else closeEntity();
}

/** Right-hand panel with the editor for the selected entity (?sel=). */
export function DetailDrawer() {
  const { sel } = useRoute();
  const [width, setWidth] = useGlobalPref('drawer.width', DEFAULT_WIDTH);
  const [pinned, setPinned] = useGlobalPref('drawer.pinned', false);
  const [full, setFull] = useState(false);
  useEscape(!!sel, onEscape);
  if (!sel) return null;
  return (
    <aside className={cx('drawer', full && 'is-full', pinned && !full && 'is-pinned')} style={full ? undefined : { width: `${width}rem` }} aria-label="Entry details">
      {!full && <ResizeHandle side="left" width={width} min={24} max={80} onResize={setWidth} onReset={() => setWidth(DEFAULT_WIDTH)} label="Resize details" />}
      <div className="drawer-scroll" key={sel}>
        {/* A name inside the panel shows that entry in the panel: she is reading here already. */}
        <OnPage value={false}><PickContext.Provider value={openEntity}><ErrorBoundary label="This entry" resetKey={sel}>
          <EntityEditor
            id={sel}
            headerExtra={(
              <>
                {!full && <IconButton icon={pinned ? 'PinOff' : 'Pin'} active={pinned || undefined} label={pinned ? 'Float over the view' : 'Dock beside the view'} onClick={() => setPinned(!pinned)} />}
                <IconButton icon={full ? 'Minimize2' : 'Maximize2'} label={full ? 'Back to side panel' : 'Expand to full width'} onClick={() => setFull(!full)} />
                <IconButton icon="X" label="Close (Esc)" onClick={closeEntity} />
              </>
            )}
          />
        </ErrorBoundary></PickContext.Provider></OnPage>
      </div>
    </aside>
  );
}
