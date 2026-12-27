// How developed each collection is: one line per collection, grouped as in the sidebar.

import { useMemo } from 'react';
import type { Maturity } from '../../../shared/types.ts';
import { COLLECTIONS, MATURITY } from '../../../shared/schema.ts';
import type { NavGroup } from '../../../shared/schema.ts';
import { inBranch } from '../../../shared/graph.ts';
import { hrefFor } from '../../lib/router.ts';
import { useIndex, useBadger } from '../../lib/store.ts';
import { cx } from '../../lib/util.ts';
import { IconTile, Section, tipProps } from '../../ui/index.ts';

const AREAS: { nav: NavGroup; label: string }[] = [
  { nav: 'story', label: 'Story' }, { nav: 'world', label: 'Cast & World' }, { nav: 'mystery', label: 'Mystery' },
  { nav: 'logic', label: 'World Logic' }, { nav: 'workshop', label: 'Workshop' },
];
const STAGES = MATURITY.filter((m) => m.value !== 'cut');

export function Progress() {
  const index = useIndex();
  const activeBranch = useBadger((s) => s.activeBranch);
  const rows = useMemo(() => COLLECTIONS.map((def) => {
    const n = new Map<Maturity, number>();
    let total = 0;
    for (const e of index.byType[def.key] ?? []) {
      if (e.status === 'cut' || !inBranch(e, activeBranch, index)) continue;
      const stage = STAGES.find((s) => s.value === e.status)?.value ?? 'seed';
      n.set(stage, (n.get(stage) ?? 0) + 1);
      total++;
    }
    return { def, total, parts: STAGES.map((s) => ({ ...s, n: n.get(s.value) ?? 0 })).filter((p) => p.n > 0) };
  }), [index, activeBranch]);

  return (
    <Section title="Where things stand" icon="Layers" hue="mint" collapsible defaultOpen={false} prefKey="dash.progress">
      {/* Under the heading, where it can wrap: the column may be too narrow for it beside the title. */}
      <div className="row gap-3 dash-legend">{STAGES.map((s) => <span key={s.value} className="row gap-1 meta"><span className="dash-swatch" data-hue={s.hue} />{s.label}</span>)}</div>
      <div className="dash-areas">
        {AREAS.map((area) => (
          <div key={area.nav} className="dash-area">
            <span className="label">{area.label}</span>
            <ul>
              {rows.filter((r) => r.def.nav === area.nav).map(({ def, total, parts }) => {
                const text = parts.map((p) => `${p.n} ${p.label.toLowerCase()}`).join(', ');
                return (
                  <li key={def.key}>
                    <a className={cx('dash-area-row', !total && 'is-empty')} href={hrefFor('c', def.key)} aria-label={`${def.plural}: ${total}${text ? ` (${text})` : ''}`} {...tipProps(text)}>
                      <IconTile size="sm" icon={def.icon} hue={def.hue} />
                      <span className="truncate">{def.plural}</span>
                      <span className="meta dash-area-count">{total}</span>
                      <span className="dash-bar">{parts.map((p) => <span key={p.value} data-hue={p.hue} style={{ flexGrow: p.n }} />)}</span>
                    </a>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
}
