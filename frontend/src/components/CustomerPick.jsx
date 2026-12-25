import { useState } from 'react';
import { ActionIcon, Button, Group, Popover, Stack, Text, TextInput, UnstyledButton } from '@mantine/core';
import { UserPlus, X } from 'lucide-react';
import { useDebouncedValue } from '@mantine/hooks';
import { useGet } from '../lib/data';
import { useCan } from '../lib/session';
import { plural } from '../lib/format';

/** Find a guest by name or number, or type a new one. value: { customerId, customerName, customerPhone } */
export default function CustomerPick({ value, onChange, disabled }) {
  const can = useCan();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: '', phone: '' });
  const [q] = useDebouncedValue(f.phone || f.name, 250);
  const found = useGet(open && can('view_customers') && q.length > 2 ? '/customers' : null, { q, limit: 5 });
  const close = (v) => { onChange(v); setOpen(false); setF({ name: '', phone: '' }); };
  if (value?.customerName || value?.customerPhone) return <span className="guest"><span><strong>{value.customerName || 'Guest'}</strong> {value.customerPhone}</span>{!disabled && <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Remove customer" onClick={() => onChange({})}><X size={14} /></ActionIcon>}</span>;
  return (
    <Popover opened={open} onChange={setOpen} width={290} position="bottom-end" trapFocus shadow="md">
      <Popover.Target><Button variant="default" size="sm" leftSection={<UserPlus size={16} />} onClick={() => setOpen(!open)} disabled={disabled}>Customer</Button></Popover.Target>
      <Popover.Dropdown>
        <form onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); close({ customerName: f.name.trim(), customerPhone: f.phone.trim() }); }}>
          <Stack gap="xs">
            <TextInput label="Mobile number" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.currentTarget.value })} />
            <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} />
            {q.length > 2 && found.data?.items.map((c) => <UnstyledButton key={c._id} type="button" className="pick" onClick={() => close({ customerId: c._id, customerName: c.name, customerPhone: c.phone, deliveryAddress: c.address })}><strong>{c.name}</strong><small>{c.phone}, {plural(c.visits, 'visit')}</small></UnstyledButton>)}
            <Group justify="flex-end"><Button type="submit" size="xs" disabled={!f.name.trim()}>Use this name</Button></Group>
            {!f.name && <Text size="xs" c="gray.6">A name and number together save the guest for next time.</Text>}
          </Stack>
        </form>
      </Popover.Dropdown>
    </Popover>
  );
}
