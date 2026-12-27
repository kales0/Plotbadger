import type { FieldOption } from '../../../shared/schema.ts';
import { Badge, Button, Chip, Menu } from '../../ui/index.ts';
import type { MenuItem } from '../../ui/index.ts';

export interface FilterGroup { label: string; options: FieldOption[]; value: string[]; onChange: (value: string[]) => void }

/** The filters that are used less often, under one button: each property with its choices under its own heading. */
export function MoreFilters({ groups, onClear }: { groups: FilterGroup[]; /** Empties all of them at once. */ onClear: () => void }) {
  const shown = groups.filter((g) => g.options.length > 0);
  if (!shown.length) return null;
  const chosen = shown.reduce((n, g) => n + g.value.length, 0);
  const items: MenuItem[] = shown.flatMap((g): MenuItem[] => [
    { heading: g.label },
    ...g.options.map((o): MenuItem => ({
      label: <Chip hue={o.hue ?? 'slate'}>{o.label}</Chip>, checked: g.value.includes(o.value), keepOpen: true,
      onSelect: () => g.onChange(g.value.includes(o.value) ? g.value.filter((x) => x !== o.value) : [...g.value, o.value]),
    })),
  ]);
  if (chosen) items.push('divider', { label: 'Clear', icon: 'X', onSelect: onClear });
  return (
    <Menu
      label="More filters"
      items={items}
      trigger={(p) => <Button size="sm" iconEnd="ChevronDown" hue={chosen ? 'lavender' : undefined} {...p}>More filters{chosen > 0 && <> <Badge solid>{chosen}</Badge></>}</Button>}
    />
  );
}

/** Several choices from one property. The button shows what is chosen. */
export function FilterMenu({ label, options, value, onChange }: { label: string; options: FieldOption[]; value: string[]; onChange: (value: string[]) => void }) {
  if (!options.length) return null;
  const chosen = options.filter((o) => value.includes(o.value)).map((o) => o.label);
  return (
    <Menu
      label={`Filter by ${label.toLowerCase()}`}
      items={[
        ...options.map((o) => ({
          label: <Chip hue={o.hue ?? 'slate'}>{o.label}</Chip>, checked: value.includes(o.value), keepOpen: true,
          onSelect: () => onChange(value.includes(o.value) ? value.filter((x) => x !== o.value) : [...value, o.value]),
        })),
        ...(value.length ? ['divider' as const, { label: 'Clear', icon: 'X', onSelect: () => onChange([]) }] : []),
      ]}
      trigger={(p) => (
        <Button size="sm" iconEnd="ChevronDown" hue={value.length ? 'lavender' : undefined} {...p}>
          {chosen.length === 0 ? label : chosen.length <= 2 ? chosen.join(', ') : `${label}: ${chosen.length}`}
        </Button>
      )}
    />
  );
}
