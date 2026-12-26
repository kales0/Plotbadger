// The act bands behind the beats, drawn in canvas space so they pan and zoom with them. Headers keep
// a readable size when zoomed out.

import { memo } from 'react';
import { useStore, ViewportPortal } from '@xyflow/react';
import { ReviewDot, useFlash } from '../../entity/index.ts';
import { openEntity } from '../../lib/router.ts';
import { useEntity } from '../../lib/store.ts';
import { FocusButton, useFocusedAct } from '../../story/focusActions.tsx';
import { asString, cx, plural } from '../../lib/util.ts';
import { Button, Icon, IconButton } from '../../ui/index.ts';
import { useFlowActions } from './context.ts';
import type { Band, FlowLayout } from './flowLayout.ts';

const MAX_GROW = 3.5;

interface BandViewProps { band: Band; top: number; bottom: number; rem: number; grow: number; target: boolean; focused: boolean }

const BandView = memo(function BandView({ band, top, bottom, rem, grow, target, focused }: BandViewProps) {
  const act = useEntity(band.act || undefined);
  const flash = useFlash(band.act || undefined);
  const flow = useFlowActions();
  const name = band.act ? asString(act?.name) || band.act : 'Unplaced';
  const question = asString(act?.question);
  const x = band.left * rem;
  const y = top * rem;
  const width = (band.right - band.left) * rem;
  return (
    <>
      <div className={cx('flow-band', focused && 'is-focused', target && 'is-target', !band.act && 'is-unplaced')} style={{ transform: `translate(${x}px, ${y}px)`, width, height: (bottom - top) * rem }}>
        {band.count === 0 && <Button className="flow-band-add nopan" variant="ghost" icon="Plus" onClick={() => flow.addToAct(band.act)}>Add a beat</Button>}
      </div>
      <div className={cx('flow-band-head', flash && 'flash')} style={{ transform: `translate(${x}px, ${y}px) translateY(-100%) scale(${grow})`, maxWidth: width / grow }}>
        <div className="row gap-1">
          {band.act
            ? (
              <button type="button" className="flow-band-name nopan" onClick={() => openEntity(band.act)}>
                <Icon name="Columns3" /><span className="title truncate">{name}</span>
              </button>
            )
            : <span className="flow-band-name"><span className="title truncate muted">{name}</span></span>}
          {band.act && <ReviewDot id={band.act} small />}
          <span className="meta flow-band-count">{plural(band.count, 'beat')}</span>
          <IconButton className="nopan" size="sm" icon="Plus" label={band.act ? `Add a beat to ${name}` : 'Add a beat'} onClick={() => flow.addToAct(band.act)} />
          {act && act.status !== 'cut' && <FocusButton kind="act" id={act.id} className="nopan" />}
        </div>
        {question && <div className="meta truncate flow-band-question">{question}</div>}
      </div>
    </>
  );
});

export const Bands = memo(function Bands({ layout, rem, targets }: { layout: FlowLayout; rem: number; targets: string }) {
  // Rounded so that zooming does not re-render on every frame.
  const grow = useStore((s) => Math.round(Math.min(MAX_GROW, Math.max(1, 1 / s.transform[2])) * 20) / 20);
  const flow = useFlowActions();
  const focused = useFocusedAct();
  const lit = targets.split(' ');
  const last = layout.bands[layout.bands.length - 1];
  return (
    <ViewportPortal>
      <div className="flow-bands">
        {layout.bands.map((b) => (
          <BandView key={b.act || '-'} band={b} top={layout.top} bottom={layout.bottom} rem={rem} grow={grow} target={lit.includes(b.act || '-')} focused={!!b.act && b.act === focused} />
        ))}
        {last && (
          <div className="flow-add-act nopan" style={{ transform: `translate(${(last.right + 1) * rem}px, ${layout.top * rem}px) scale(${grow})` }}>
            <Button icon="Plus" onClick={flow.addAct}>Add act</Button>
          </div>
        )}
      </div>
    </ViewportPortal>
  );
});
