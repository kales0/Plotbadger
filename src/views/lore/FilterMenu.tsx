import type { FieldOption } from '../../../shared/schema.ts';
import { Button, Chip, Menu } from '../../ui/index.ts';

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
