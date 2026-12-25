import { Group, Select, TextInput } from '@mantine/core';
import { useState } from 'react';
import { addDays, today as businessDay } from '../lib/format';

const PRESETS = [
  ['today', 'Today', (t) => [t, t]], ['yesterday', 'Yesterday', (t) => [addDays(t, -1), addDays(t, -1)]], ['7', 'Last 7 days', (t) => [addDays(t, -6), t]], ['30', 'Last 30 days', (t) => [addDays(t, -29), t]],
  ['month', 'This month', (t) => [`${t.slice(0, 7)}-01`, t]], ['last', 'Last month', (t) => { const end = addDays(`${t.slice(0, 7)}-01`, -1); return [`${end.slice(0, 7)}-01`, end]; }],
];
/** value: { from, to } as YYYY-MM-DD */
export default function DateRange({ value, onChange, today = businessDay() }) {
  const [custom, setCustom] = useState(false);
  const preset = PRESETS.find(([, , f]) => { const [a, b] = f(today); return a === value.from && b === value.to; })?.[0];
  return (
    <Group gap={8}>
      <Select aria-label="Period" w={148} allowDeselect={false} value={custom || !preset ? 'custom' : preset} data={[...PRESETS.map(([v, l]) => ({ value: v, label: l })), { value: 'custom', label: 'Choose dates' }]}
        onChange={(v) => { setCustom(v === 'custom'); const p = PRESETS.find((x) => x[0] === v); if (p) { const [from, to] = p[2](today); onChange({ from, to }); } }} />
      {(custom || !preset) && (
        <><TextInput type="date" aria-label="From" value={value.from} max={value.to} onChange={(e) => e.currentTarget.value && onChange({ from: e.currentTarget.value, to: e.currentTarget.value > value.to ? e.currentTarget.value : value.to })} />
          <TextInput type="date" aria-label="To" value={value.to} min={value.from} onChange={(e) => e.currentTarget.value && onChange({ from: e.currentTarget.value < value.from ? e.currentTarget.value : value.from, to: e.currentTarget.value })} /></>
      )}
    </Group>
  );
}
