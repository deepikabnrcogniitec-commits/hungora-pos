import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Drawer, SegmentedControl, Select, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { ClipboardList, Search } from 'lucide-react';
import DateRange from '../components/DateRange';
import OrderView from '../components/OrderView';
import { DataTable, Empty, Loaded, PageHead, Pager, Panel, PayPill, Pill } from '../components/ui';
import { useGet } from '../lib/data';
import { ago, dateTime, money, ORDER_TYPES, today, where } from '../lib/format';

export default function Orders() {
  const go = useNavigate();
  const { id } = useParams();
  const [query] = useSearchParams();
  const [view, setView] = useState(query.get('from') ? 'all' : 'open');
  const [range, setRange] = useState(() => ({ from: query.get('from') || today(), to: query.get('to') || today() }));
  const [f, setF] = useState({ q: '', type: null, status: query.get('status') });
  const [page, setPage] = useState(1);
  const [text] = useDebouncedValue(f.q, 300);
  const change = (v) => { setF({ ...f, ...v }); setPage(1); };
  const q = useGet('/orders', { page, limit: 25, q: text || undefined, type: f.type || undefined, ...(view === 'open' ? { open: true } : { ...range, status: f.status || undefined }) });
  return (
    <>
      <PageHead title="Orders">
        <SegmentedControl value={view} onChange={(v) => { setView(v); setPage(1); }} data={[{ value: 'open', label: 'Open now' }, { value: 'all', label: 'History' }]} />
      </PageHead>
      <div className="toolbar">
        <TextInput leftSection={<Search size={16} />} placeholder="Order, table, invoice, name or phone" aria-label="Search orders" value={f.q} onChange={(e) => change({ q: e.currentTarget.value })} w={290} />
        <Select aria-label="Order type" placeholder="All types" clearable w={140} value={f.type} onChange={(type) => change({ type })} data={Object.entries(ORDER_TYPES).map(([value, label]) => ({ value, label }))} />
        {view === 'all' && <><Select aria-label="Status" placeholder="Any status" clearable w={140} value={f.status} onChange={(status) => change({ status })} data={[['pending', 'In kitchen'], ['preparing', 'Preparing'], ['ready', 'Ready'], ['served', 'Served'], ['completed', 'Completed'], ['cancelled', 'Cancelled'], ['held', 'Held']].map(([value, label]) => ({ value, label }))} /><DateRange value={range} onChange={(r) => { setRange(r); setPage(1); }} /></>}
      </div>
      <Panel flush>
        <Loaded query={q} empty={<Empty icon={ClipboardList} title={view === 'open' ? 'No open orders' : 'No orders match'}>{view === 'open' ? 'New orders appear here the moment they are placed.' : 'Try other dates or clear the filters.'}</Empty>}>{(d) => (
          <>
            <DataTable rows={d.items} onRow={(o) => go(`/orders/${o._id}`)} columns={[
              { key: 'orderNumber', label: 'Order', render: (o) => <b>#{o.orderNumber}</b> }, { key: 'for', label: 'For', render: (o) => <>{where(o)}{o.customerName && <small>{o.customerName}</small>}</> },
              { key: 'items', label: 'Items', hide: true, render: (o) => <span className="clip">{o.items.filter((i) => i.kitchenStatus !== 'cancelled').map((i) => `${i.quantity} ${i.name}`).join(', ')}</span> },
              { key: 'status', label: 'Status', render: (o) => <Pill s={o.status} /> }, { key: 'pay', label: 'Payment', hide: true, render: (o) => <PayPill s={o.paymentStatus} /> },
              { key: 'at', label: 'Opened', hide: true, render: (o) => (view === 'open' ? `${ago(o.createdAt)}` : dateTime(o.createdAt)) }, { key: 'staff', label: 'Staff', hide: true, render: (o) => o.waiterName }, { key: 'total', label: 'Total', num: true, render: (o) => money(o.total) },
            ]} />
            <Pager data={d} page={page} onPage={setPage} what="order" />
          </>
        )}</Loaded>
      </Panel>
      <Drawer opened={Boolean(id)} onClose={() => go('/orders')} position="right" size={480} title="Order details">{id && <OrderView id={id} onClose={() => go('/orders')} />}</Drawer>
    </>
  );
}
