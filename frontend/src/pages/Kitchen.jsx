import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Select, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { ChefHat, MonitorPlay, Printer, Search } from 'lucide-react';
import DateRange from '../components/DateRange';
import { DataTable, Empty, Loaded, PageHead, Pager, Panel, Pill } from '../components/ui';
import { toastError, toastOk, useGet } from '../lib/data';
import { dateTime, label, minutesSince, ORDER_TYPES, time, today } from '../lib/format';
import { reprintKot } from '../lib/print';

export default function Kitchen() {
  const [f, setF] = useState(() => ({ from: today(), to: today(), status: null, station: null, q: '' }));
  const [page, setPage] = useState(1);
  const [text] = useDebouncedValue(f.q, 300);
  const stations = useGet('/kots/stations').data || [];
  const set = (v) => { setF({ ...f, ...v }); setPage(1); };
  const q = useGet('/kots', { page, from: f.from, to: f.to, status: f.status || undefined, station: f.station || undefined, q: text || undefined });
  const print = (id) => reprintKot(id).then((m) => m && toastOk(m)).catch(toastError);
  return (
    <>
      <PageHead title="Kitchen tickets"><Button component={Link} to="/kds" leftSection={<MonitorPlay size={17} />}>Open kitchen display</Button></PageHead>
      <div className="toolbar">
        <TextInput leftSection={<Search size={16} />} placeholder="KOT, order or table number" aria-label="Search tickets" value={f.q} onChange={(e) => set({ q: e.currentTarget.value })} w={240} />
        <Select aria-label="Status" placeholder="Any status" clearable w={140} value={f.status} onChange={(status) => set({ status })} data={['new', 'accepted', 'preparing', 'ready', 'served', 'cancelled'].map((v) => ({ value: v, label: label(v) }))} />
        {stations.length > 1 && <Select aria-label="Station" placeholder="All stations" clearable w={160} value={f.station} onChange={(station) => set({ station })} data={stations.map((s) => ({ value: s._id, label: s.name }))} />}
        <DateRange value={f} onChange={set} />
      </div>
      <Panel flush><Loaded query={q} empty={<Empty icon={ChefHat} title="No tickets match" />}>{(d) => <>
        <DataTable rows={d.items} columns={[
          { key: 'number', label: 'KOT', render: (k) => <b>{k.number}</b> }, { key: 'for', label: 'For', render: (k) => <>{k.tableNumber ? `Table ${k.tableNumber}` : ORDER_TYPES[k.orderType]}<small>#{k.orderNumber}</small></> }, { key: 'items', label: 'Items', render: (k) => k.items.map((i) => `${i.quantity} ${i.name}`).join(', ') },
          { key: 'stationName', label: 'Station', hide: true }, { key: 'status', label: 'Status', render: (k) => <Pill s={k.status} /> }, { key: 'at', label: 'Sent', hide: true, render: (k) => (f.from === f.to ? time(k.createdAt) : dateTime(k.createdAt)) }, { key: 'took', label: 'Time to ready', num: true, hide: true, render: (k) => (k.readyAt ? `${minutesSince(k.createdAt, new Date(k.readyAt))} min` : '') },
          { key: 'x', label: '', render: (k) => <Button size="compact-sm" variant="subtle" leftSection={<Printer size={14} />} onClick={() => print(k._id)}>Print</Button> },
        ]} /><Pager data={d} page={page} onPage={setPage} what="ticket" /></>}</Loaded></Panel>
    </>
  );
}
