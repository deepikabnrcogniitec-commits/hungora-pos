import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Button, Drawer, Group, Modal, NumberInput, SegmentedControl, Stack, Text } from '@mantine/core';
import { Bike } from 'lucide-react';
import OrderView from '../components/OrderView';
import { Confirm, DataTable, Empty, Loaded, PageHead, Panel, Pill } from '../components/ui';
import { useGet, useSend } from '../lib/data';
import { useCan } from '../lib/session';
import { useNow } from '../lib/hooks';
import { ago, dateTime, label, minutesSince, money, PLATFORMS } from '../lib/format';

const COLS = [['new', 'New'], ['accepted', 'In the kitchen'], ['ready', 'Ready for pickup']];

export default function OnlineOrders() {
  const can = useCan();
  const now = useNow();
  const [tab, setTab] = useState('live');
  const [open, setOpen] = useState(null);
  const [accept, setAccept] = useState(null);
  const [prep, setPrep] = useState(20);
  const [reject, setReject] = useState(null);
  const live = useGet('/orders/online', undefined, { refetchInterval: 30000 });
  const past = useGet(tab === 'past' ? '/orders' : null, { type: 'online', status: 'completed,cancelled', limit: 50 });
  const configs = useGet(can('manage_aggregators') ? '/aggregator/config' : null);
  const send = useSend({ refresh: ['orders', 'kots'] });
  const linked = configs.data?.filter((c) => c.isEnabled) || [];
  const stage = (o) => (o.platformStatus === 'new' ? 'new' : o.status === 'ready' || o.platformStatus === 'ready' ? 'ready' : 'accepted');
  return (
    <>
      <PageHead title="Online orders"><SegmentedControl value={tab} onChange={setTab} data={[{ value: 'live', label: 'Live' }, { value: 'past', label: 'Finished' }]} /></PageHead>
      {configs.data && !linked.length && <Alert mb="md" title="No delivery platform is linked yet">Orders from Swiggy, Zomato and others arrive here once you add your partner details. <Link to="/admin/aggregators">Open integrations</Link></Alert>}
      {tab === 'live' ? (
        <Loaded query={live}>{(rows) => (
          <div className="lanes">{COLS.map(([key, name]) => { const list = rows.filter((o) => stage(o) === key); return (
            <section key={key} aria-label={name}><h2>{name} <span>{list.length}</span></h2>
              {list.map((o) => (
                <article key={o._id} className={`online ${key === 'new' && minutesSince(o.createdAt, now) >= 3 ? 'is-late' : ''}`}>
                  <button type="button" onClick={() => setOpen(o._id)}><strong>{PLATFORMS[o.platform] || label(o.platform)}</strong><b>{money(o.total)}</b><small>{o.platformOrderId}, {ago(o.createdAt, now)}</small></button>
                  <ul>{o.items.map((i) => <li key={i._id}>{i.quantity} × {i.name}</li>)}</ul>
                  {o.notes && <p className="note">{o.notes}</p>}
                  {can('accept_online_orders') && <Group gap={8} grow>{key === 'new' ? <><Button size="sm" color="gold.5" c="blue.9" onClick={() => setAccept(o)}>Accept</Button><Button size="sm" variant="default" onClick={() => setReject(o)}>Reject</Button></> : key === 'accepted' ? <Button size="sm" variant="light" color="green" onClick={() => send.mutate({ url: `/aggregator/orders/${o._id}/ready` })}>Mark ready</Button> : <Button size="sm" color="green" onClick={() => send.mutate({ url: `/orders/${o._id}/serve` })}>Picked up</Button>}</Group>}
                </article>
              ))}
              {!list.length && <p className="lane-empty">{key === 'new' ? 'New orders ring here.' : 'None right now.'}</p>}
            </section>
          ); })}</div>
        )}</Loaded>
      ) : <Panel flush><Loaded query={past} empty={<Empty icon={Bike} title="No finished online orders" />}>{(d) => <DataTable rows={d.items} onRow={(o) => setOpen(o._id)} columns={[{ key: 'p', label: 'Platform', render: (o) => PLATFORMS[o.platform] || label(o.platform) }, { key: 'platformOrderId', label: 'Platform order' }, { key: 'at', label: 'Received', hide: true, render: (o) => dateTime(o.createdAt) }, { key: 'status', label: 'Status', render: (o) => <Pill s={o.status} /> }, { key: 'total', label: 'Total', num: true, render: (o) => money(o.total) }]} />}</Loaded></Panel>}
      <Drawer opened={Boolean(open)} onClose={() => setOpen(null)} position="right" size={480} title="Order details">{open && <OrderView id={open} onClose={() => setOpen(null)} />}</Drawer>
      <Modal opened={Boolean(accept)} onClose={() => setAccept(null)} title={`Accept order ${accept?.platformOrderId || ''}`} size="sm">
        <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/orders/${accept._id}/accept`, data: { prepTime: prep } }, { onSuccess: () => setAccept(null) }); }}><Stack><NumberInput label="Ready in" suffix=" minutes" min={1} max={180} hideControls={false} value={prep} onChange={(v) => setPrep(Number(v) || 20)} data-autofocus /><Text size="sm" c="gray.7">The order goes straight to the kitchen.</Text><Button type="submit" loading={send.isPending}>Accept and send to kitchen</Button></Stack></form>
      </Modal>
      <Confirm opened={Boolean(reject)} onClose={() => setReject(null)} title="Reject this order?" action="Reject order" reason onConfirm={(reason) => send.mutateAsync({ url: `/orders/${reject._id}/reject`, data: { reason } }).then(() => true, () => false)}>The platform is told, and the customer is refunded by the platform.</Confirm>
    </>
  );
}
