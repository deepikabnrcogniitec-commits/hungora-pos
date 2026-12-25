import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Checkbox, Drawer, Group, Modal, NumberInput, Select, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { Plus, Search, Users } from 'lucide-react';
import { Confirm, DataTable, Empty, Figure, Loaded, PageHead, Pager, Panel, Pill } from '../components/ui';
import { useGet, useSend } from '../lib/data';
import { useCan } from '../lib/session';
import { date, label, money, number, plural, price, where, ymd } from '../lib/format';

const SEG = { new: ['New', 'blue'], regular: ['Regular', 'green'], vip: ['VIP', 'gold'], lapsed: ['Not seen lately', 'gray'] };

function Form({ c, onClose }) {
  const can = useCan();
  const [f, setF] = useState({ name: c.name || '', phone: c.phone || '', email: c.email || '', address: c.address || '', birthday: c.birthday ? ymd(c.birthday) : '', preferences: c.preferences || '', marketingConsent: Boolean(c.marketingConsent), ...(can('approve_discount') && { discountPercent: c.discountPercent || 0 }) });
  const send = useSend({ refresh: ['customers'], success: 'Customer saved', onSuccess: onClose });
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.currentTarget.value }) });
  return (
    <Modal opened onClose={onClose} title={c._id ? 'Edit customer' : 'Add a customer'}><form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/customers${c._id ? `/${c._id}` : ''}`, method: c._id ? 'put' : 'post', data: f }); }}><Stack>
      <Group grow><TextInput label="Name" {...bind('name')} required data-autofocus /><TextInput label="Mobile number" inputMode="tel" {...bind('phone')} required /></Group>
      <Group grow><TextInput label="Email" type="email" {...bind('email')} /><TextInput label="Birthday" type="date" {...bind('birthday')} /></Group>
      <Textarea label="Address" autosize {...bind('address')} /><TextInput label="Preferences" placeholder="Jain food, window table" {...bind('preferences')} />
      {can('approve_discount') && <NumberInput label="Discount on every bill" description="Staff can add it at billing without asking a manager" suffix="%" min={0} max={100} decimalScale={2} value={f.discountPercent} onChange={(v) => setF({ ...f, discountPercent: Number(v) || 0 })} />}
      <Checkbox label="Agreed to receive offers" checked={f.marketingConsent} onChange={(e) => setF({ ...f, marketingConsent: e.currentTarget.checked })} />
      <Button type="submit" loading={send.isPending}>Save</Button>
    </Stack></form></Modal>
  );
}
function Detail({ id, onEdit, onClose }) {
  const can = useCan();
  const go = useNavigate();
  const q = useGet(`/customers/${id}`);
  const [ask, setAsk] = useState(null);
  const [p, setP] = useState({ points: '', note: '' });
  const send = useSend({ refresh: ['customers'] });
  return (
    <Loaded query={q}>{(c) => (
      <Stack>
        <div><Group gap={8}><Text fw={600} fz="lg">{c.name}</Text>{c.segments.map((s) => <Pill key={s} tone={SEG[s][1]}>{SEG[s][0]}</Pill>)}</Group><Text size="sm" c="gray.7">{[c.phone, c.email].filter(Boolean).join(', ')}</Text>{c.address && <Text size="sm">{c.address}</Text>}{c.discountPercent > 0 && <Text size="sm" className="t-green">{c.discountPercent}% off every bill</Text>}{c.preferences && <p className="note">{c.preferences}</p>}</div>
        <div className="figures"><Figure name="Visits" value={c.visits} note={c.daysBetweenVisits ? `every ${plural(c.daysBetweenVisits, 'day')}` : undefined} /><Figure name="Spent" value={price(c.totalSpent)} note={`${money(c.averageSpend)} a visit`} /><Figure name="Points" value={c.loyaltyPoints} /></div>
        <Group gap={8}>{can('manage_customers') && <Button size="xs" variant="light" onClick={() => onEdit(c)}>Edit</Button>}{can('approve_discount') && <Button size="xs" variant="default" onClick={() => setAsk('points')}>Adjust points</Button>}{can('manage_customers') && <Button size="xs" variant="subtle" color="red" onClick={() => setAsk('remove')}>Remove</Button>}</Group>
        {c.favourites.length > 0 && <div><h3 className="sub">Orders most often</h3><Text size="sm">{c.favourites.map((f) => `${f.name} (${f.quantity})`).join(', ')}</Text></div>}
        <div><h3 className="sub">Orders</h3>{c.orders.length ? <ul className="lines">{c.orders.map((o) => <li key={o._id}><button type="button" className="link" onClick={() => go(`/orders/${o._id}`)}>#{o.orderNumber}</button><small>{date(o.createdAt)}, {where(o)}</small><b>{money(o.total)}</b></li>)}</ul> : <Text size="sm" c="gray.6">No orders yet.</Text>}</div>
        {c.loyalty.length > 0 && <div><h3 className="sub">Points</h3><ul className="lines">{c.loyalty.map((l) => <li key={l._id}><span>{label(l.type)}</span><small>{date(l.createdAt)}{l.note ? `, ${l.note}` : ''}</small><b>{l.points > 0 ? '+' : ''}{number(l.points)}</b></li>)}</ul></div>}
        <Modal opened={ask === 'points'} onClose={() => setAsk(null)} title="Adjust points" size="sm"><form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/customers/${id}/points`, data: { points: Number(p.points), note: p.note } }, { onSuccess: () => { setAsk(null); setP({ points: '', note: '' }); } }); }}><Stack><NumberInput label="Points to add" description="Use a minus sign to take points away" allowDecimal={false} value={p.points} onChange={(points) => setP({ ...p, points })} required data-autofocus /><TextInput label="Reason" value={p.note} onChange={(e) => setP({ ...p, note: e.currentTarget.value })} required /><Button type="submit" loading={send.isPending}>Save</Button></Stack></form></Modal>
        <Confirm opened={ask === 'remove'} onClose={() => setAsk(null)} title={`Remove ${c.name}?`} action="Remove customer" onConfirm={() => send.mutateAsync({ url: `/customers/${id}`, method: 'delete' }).then(() => { onClose(); return true; }, () => false)}>They leave the customer list. Past bills stay as they are.</Confirm>
      </Stack>
    )}</Loaded>
  );
}
export default function Customers() {
  const can = useCan();
  const [text, setText] = useState('');
  const [find] = useDebouncedValue(text, 300);
  const [segment, setSegment] = useState(null);
  const [sort, setSort] = useState('recent');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const counts = useGet('/customers/segments').data;
  const q = useGet('/customers', { page, q: find || undefined, segment: segment || undefined, sort });
  return (
    <>
      <PageHead title="Customers">{can('manage_customers') && <Button leftSection={<Plus size={16} />} onClick={() => setForm({})}>Add customer</Button>}</PageHead>
      <div className="toolbar"><TextInput leftSection={<Search size={16} />} placeholder="Name, phone or email" aria-label="Search customers" value={text} onChange={(e) => { setText(e.currentTarget.value); setPage(1); }} w={260} />
        <Select aria-label="Group" clearable placeholder={`Everyone${counts ? ` (${counts.all})` : ''}`} w={190} value={segment} onChange={(v) => { setSegment(v); setPage(1); }} data={Object.entries(SEG).map(([k, [n]]) => ({ value: k, label: `${n}${counts ? ` (${counts[k]})` : ''}` }))} />
        <Select aria-label="Sort by" allowDeselect={false} w={150} value={sort} onChange={setSort} data={[['recent', 'Latest visit'], ['spent', 'Most spent'], ['visits', 'Most visits'], ['name', 'Name']].map(([value, l]) => ({ value, label: l }))} /></div>
      <Panel flush><Loaded query={q} empty={<Empty icon={Users} title="No customers here yet">Add a name and number to an order and the guest is saved automatically.</Empty>}>{(d) => <><DataTable rows={d.items} onRow={(c) => setOpen(c._id)} columns={[
        { key: 'name', label: 'Customer', render: (c) => <><b>{c.name}</b><small>{c.phone}</small></> }, { key: 'seg', label: 'Group', hide: true, render: (c) => <Group gap={4}>{c.segments.map((s) => <Pill key={s} tone={SEG[s][1]}>{SEG[s][0]}</Pill>)}</Group> }, { key: 'visits', label: 'Visits', num: true }, { key: 'spent', label: 'Spent', num: true, render: (c) => money(c.totalSpent) }, { key: 'loyaltyPoints', label: 'Points', num: true, hide: true }, { key: 'last', label: 'Last visit', hide: true, render: (c) => date(c.lastVisitAt) },
      ]} /><Pager data={d} page={page} onPage={setPage} what="customer" /></>}</Loaded></Panel>
      <Drawer opened={Boolean(open)} onClose={() => setOpen(null)} position="right" size={440} title="Customer">{open && <Detail id={open} onClose={() => setOpen(null)} onEdit={setForm} />}</Drawer>
      {form && <Form c={form} onClose={() => setForm(null)} />}
    </>
  );
}
