import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Group, Modal, NumberInput, Select, Stack, Textarea, TextInput } from '@mantine/core';
import { CalendarDays, ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import { DataTable, Empty, Loaded, PageHead, Panel, Pill } from '../components/ui';
import { useGet, useSend } from '../lib/data';
import { useCan } from '../lib/session';
import { addDays, day, getZone, plural, time, today, ymd } from '../lib/format';

/** Turn a date and time typed in the restaurant's time zone into a moment. */
const toMoment = (d, t) => {
  const guess = new Date(`${d}T${t}:00Z`);
  const seen = new Date(guess.toLocaleString('en-US', { timeZone: getZone() })) - new Date(guess.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(guess.getTime() - seen).toISOString();
};
const clock = (d) => new Intl.DateTimeFormat('en-GB', { timeZone: getZone(), hour: '2-digit', minute: '2-digit' }).format(new Date(d));

function Form({ r, date, onClose }) {
  const tables = useGet('/tables').data || [];
  const [f, setF] = useState({ name: r.name || '', phone: r.phone || '', partySize: r.partySize || 2, date: r.startAt ? ymd(r.startAt) : date < ymd() ? ymd() : date, time: r.startAt ? clock(r.startAt) : '19:30', durationMinutes: String(r.durationMinutes || 90), table: r.table?._id || null, notes: r.notes || '' });
  const send = useSend({ refresh: ['tables'], success: 'Booking saved', onSuccess: onClose });
  const set = (k) => (e) => setF({ ...f, [k]: e?.currentTarget ? e.currentTarget.value : e });
  const save = (e) => { e.preventDefault(); const { date: d, time: t, ...rest } = f; send.mutate({ url: `/tables/reservations${r._id ? `/${r._id}` : ''}`, method: r._id ? 'put' : 'post', data: { ...rest, durationMinutes: Number(f.durationMinutes), startAt: toMoment(d, t) } }); };
  return (
    <Modal opened onClose={onClose} title={r._id ? 'Edit booking' : 'New booking'}>
      <form onSubmit={save}><Stack>
        <Group grow><TextInput label="Guest name" value={f.name} onChange={set('name')} required data-autofocus /><TextInput label="Phone" inputMode="tel" value={f.phone} onChange={set('phone')} /></Group>
        <Group grow><TextInput type="date" label="Date" value={f.date} min={ymd()} onChange={set('date')} required /><TextInput type="time" label="Time" value={f.time} onChange={set('time')} required /></Group>
        <Group grow><NumberInput label="Guests" min={1} max={200} hideControls={false} value={f.partySize} onChange={set('partySize')} required /><Select label="Keep table for" allowDeselect={false} value={f.durationMinutes} onChange={set('durationMinutes')} data={[['60', '1 hour'], ['90', '1½ hours'], ['120', '2 hours'], ['180', '3 hours']].map(([value, label]) => ({ value, label }))} /></Group>
        <Select label="Table" placeholder="Decide later" clearable searchable value={f.table} onChange={set('table')} data={tables.map((t) => ({ value: t._id, label: `Table ${t.number}, ${t.capacity} seats${t.capacity < f.partySize ? ' (too small)' : ''}` }))} />
        <Textarea label="Notes" placeholder="Birthday, high chair" value={f.notes} onChange={set('notes')} autosize />
        <Button type="submit" loading={send.isPending}>Save booking</Button>
      </Stack></form>
    </Modal>
  );
}

export default function Reservations() {
  const go = useNavigate();
  const can = useCan();
  const [date, setDate] = useState(() => today());
  const [form, setForm] = useState(null);
  const q = useGet('/tables/reservations', { date });
  const send = useSend({ refresh: ['tables'] });
  const set = (r, status, then) => send.mutate({ url: `/tables/reservations/${r._id}`, method: 'put', data: { status } }, { onSuccess: then });
  return (
    <>
      <PageHead title="Reservations" note={q.data ? `${plural(q.data.filter((r) => r.status === 'booked').length, 'booking')} waiting, ${plural(q.data.filter((r) => ['booked', 'seated'].includes(r.status)).reduce((s, r) => s + r.partySize, 0), 'guest')}` : undefined}>
        <Group gap={4}><Button variant="default" px={10} onClick={() => setDate(addDays(date, -1))} aria-label="Day before"><ChevronLeft size={17} /></Button><TextInput type="date" aria-label="Date" value={date} onChange={(e) => e.currentTarget.value && setDate(e.currentTarget.value)} /><Button variant="default" px={10} onClick={() => setDate(addDays(date, 1))} aria-label="Next day"><ChevronRight size={17} /></Button></Group>
        {can('manage_tables') && <Button leftSection={<Plus size={16} />} onClick={() => setForm({})}>New booking</Button>}
      </PageHead>
      <Panel flush><Loaded query={q} empty={<Empty icon={CalendarDays} title={`No bookings for ${day(`${date}T12:00:00Z`)}`}>Bookings for a table block overlapping times.</Empty>}>{(rows) => (
        <DataTable rows={rows} columns={[
          { key: 'at', label: 'Time', render: (r) => <b>{time(r.startAt)}</b> }, { key: 'name', label: 'Guest', render: (r) => <>{r.name}<small>{[r.phone, r.notes].filter(Boolean).join(', ')}</small></> }, { key: 'partySize', label: 'Guests', num: true }, { key: 'table', label: 'Table', render: (r) => (r.table ? r.table.number : <span className="muted">Not set</span>) }, { key: 'status', label: 'Status', render: (r) => <Pill s={r.status} /> },
          { key: 'x', label: '', render: (r) => can('manage_tables') && r.status === 'booked' && <Group gap={6} justify="flex-end"><Button size="xs" onClick={() => set(r, 'seated', () => (r.table ? go(`/pos?table=${r.table._id}`) : go('/tables')))}>Seat</Button><Button size="xs" variant="default" onClick={() => setForm(r)}>Edit</Button><Button size="xs" variant="subtle" color="red" onClick={() => set(r, 'cancelled')}>Cancel</Button><Button size="xs" variant="subtle" color="gray" className="hide-sm" onClick={() => set(r, 'no_show')}>No show</Button></Group> },
        ]} />
      )}</Loaded></Panel>
      {form && <Form r={form} date={date} onClose={() => setForm(null)} />}
    </>
  );
}
