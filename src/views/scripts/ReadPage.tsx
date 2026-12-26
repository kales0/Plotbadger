// The script as it reads, without controls.

import { EntityLink, Markdown } from '../../entity/index.ts';
import { asRows, asString } from '../../lib/util.ts';
import { Icon } from '../../ui/index.ts';
import { lineKind } from './lines.ts';

export function ReadPage({ lines }: { lines: unknown }) {
  const rows = asRows(lines).filter((r) => asString(r.text).trim());
  if (!rows.length) return <div className="scr-page is-read"><p className="faint">No lines yet</p></div>;
  return (
    <article className="scr-page is-read">
      {rows.map((row, i) => {
        const kind = lineKind(row.kind).value;
        const speaker = asString(row.speaker);
        const before = rows[i - 1];
        // The name is given once for a run of lines by the same speaker.
        const running = !!before && lineKind(before.kind).value === kind && asString(before.speaker) === speaker;
        return (
          <div key={i} className={`scr-line is-${kind}`}>
            <div className="scr-body">
              {speaker && !running && (kind === 'dialogue' || kind === 'commentary') && <div className="scr-speaker"><EntityLink id={speaker} /></div>}
              <div className="scr-text">
                {kind === 'camera' && <span className="scr-camera-label">Camera</span>}
                {kind === 'choice' && <Icon name="CornerDownRight" size="sm" className="scr-choice-mark" />}
                <Markdown text={row.text} />
              </div>
            </div>
          </div>
        );
      })}
    </article>
  );
}
