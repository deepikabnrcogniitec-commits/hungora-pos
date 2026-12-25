import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button, SegmentedControl } from '@mantine/core';
import { ArrowDownRight, ArrowUpRight, ShoppingBag } from 'lucide-react';
import DateRange from '../components/DateRange';
import { Columns, Mix } from '../components/Charts';
import { DataTable, Empty, Figure, Loaded, PageHead, Panel, PayPill, Pill } from '../components/ui';
import { useGet } from '../lib/data';
import { useCan } from '../lib/session';
import { ago, date, METHODS, money, number, ORDER_TYPES, plural, price, today, where } from '../lib/format';

const hourName = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;
const monthName = (m) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });

function Change({ now, before }) {
  if (!before) return <>No sales in the period before</>;
  const pct = Math.round(((now - before) / before) * 100);
  const Icon = pct < 0 ? ArrowDownRight : ArrowUpRight;
  return <span className={pct < 0 ? 't-red' : 't-green'}><Icon size={13} style={{ verticalAlign: -2 }} /> {Math.abs(pct)}% on the period before</span>;
}

function Trend() {
  const [group, setGroup] = useState('day');
  const q = useGet('/dashboard/trend', { group });
  const name = { day: (p) => [date(`${p}T06:00:00Z`), p.slice(8)], week: (p) => [`Week ${p.slice(6)}, ${p.slice(0, 4)}`, `W${p.slice(6)}`], month: (p) => [monthName(p), monthName(p).split(' ')[0]] }[group];
  return (
    <Panel title="Sales trend" action={<SegmentedControl size="xs" value={group} onChange={setGroup} data={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />}>
      <Loaded query={q}>{(rows) => <Columns title={`Sales by ${group}`} last rows={rows.filter((r) => name(r.period)).map((r) => ({ key: r.period, label: name(r.period)[0], short: name(r.period)[1], value: r.sales, note: plural(r.bills, 'bill') }))} />}</Loaded>
    </Panel>
  );
}

export default function Dashboard() {
  const can = useCan();
  const go = useNavigate();
  const [range, setRange] = useState(() => ({ from: today(), to: today() }));
  const q = useGet('/dashboard', range, { refetchInterval: 60000 });
  return (
    <>
      <PageHead title="Dashboard">
        <DateRange value={range} onChange={setRange} today={q.data?.today} />
        {can('create_order') && <Button component={Link} to="/pos" color="gold.5" c="blue.9" leftSection={<ShoppingBag size={17} />}>New order</Button>}
      </PageHead>
      <Loaded query={q}>{(d) => {
        const m = d.money;
        const busy = m?.hourly.filter((h) => h.sales > 0).map((h) => h.hour) || [];
        const hours = m?.hourly.filter((h) => h.hour >= Math.min(...busy) - 1 && h.hour <= Math.max(...busy) + 1) || [];
        const link = `?from=${d.from}&to=${d.to}`;
        return (
          <>
            {m && (
              <div className="figures">
                <Figure name="Sales" value={price(m.sales)} note={<Change now={m.sales} before={m.previous.sales} />} to={can('view_reports') ? `/admin/reports${link}&report=sales` : undefined} />
                <Figure name="Bills paid" value={m.bills} note={`${money(m.average)} average`} to={can('view_orders') ? `/orders${link}` : undefined} />
                <Figure name="Net after refunds" value={price(m.net)} note={m.refunds ? `${price(m.refunds)} refunded` : 'No refunds'} />
                <Figure name="GST in sales" value={price(m.tax)} to={can('view_reports') ? `/admin/reports${link}&report=gst` : undefined} />
                <Figure name="Discounts" value={price(m.discount)} to={can('view_reports') ? `/admin/reports${link}&report=discounts` : undefined} />
              </div>
            )}
            <div className="split cols-side">
              {m ? (
                <Panel title={range.from === range.to ? 'Sales by hour' : 'Sales by hour of the day'}>
                  {busy.length ? <Columns title="Sales by hour" height={250} every={hours.length > 12 ? 2 : 1} rows={hours.map((h) => ({ key: h.hour, label: `${hourName(h.hour)} to ${hourName((h.hour + 1) % 24)}`, short: hourName(h.hour), value: h.sales, note: plural(h.bills, 'bill') }))} /> : <Empty title="No paid bills in this period">Sales appear here as soon as a bill is paid.</Empty>}
                </Panel>
              ) : <Panel title="Orders"><OrderCounts d={d} /></Panel>}
              <Panel title="Right now">
                <div className="now">
                  <Link to="/tables"><span>Tables in use</span><b>{d.tables.occupied}<small> of {d.tables.total}</small></b><div className="meter"><i style={{ width: `${d.tables.total ? (d.tables.occupied / d.tables.total) * 100 : 0}%` }} /></div></Link>
                  <Link to={can('view_kitchen') ? '/kds' : '/orders'}><span>In the kitchen</span><b>{d.kitchen.new + d.kitchen.preparing}</b><small>{d.kitchen.new} new, {d.kitchen.preparing} cooking</small></Link>
                  <Link to={can('view_kitchen') ? '/kds' : '/orders'}><span>Ready to serve</span><b className={d.kitchen.ready ? 't-green' : ''}>{d.kitchen.ready}</b></Link>
                  <Link to={can('view_kitchen') ? '/kds' : '/orders'}><span>Running late</span><b className={d.kitchen.late ? 't-red' : ''}>{d.kitchen.late}</b></Link>
                  <hr />
                  {m && <OrderCounts d={d} />}
                </div>
              </Panel>
            </div>
            <div className="split cols-2" style={{ marginTop: 14 }}>
              {can('view_reports') && <Trend />}
              {m && <Panel title="Where sales came from"><Mix empty="No paid bills in this period." rows={Object.entries(ORDER_TYPES).map(([k, l]) => ({ key: k, label: l, value: m.byType[k].sales, note: plural(m.byType[k].bills, 'bill') }))} /><h3 className="sub">How guests paid</h3><Mix empty="No payments in this period." rows={['cash', 'upi', 'card', 'online'].map((k) => { const p = m.payments.find((x) => x.method === k); return { key: k, label: METHODS[k], value: p?.amount || 0, note: plural(p?.count || 0, 'payment') }; }).filter((r) => r.value)} /></Panel>}
              <Panel title="Best sellers" action={can('view_reports') && <Link to={`/admin/reports${link}&report=items`}>All items</Link>}>
                {d.bestSellers.length ? <ol className="rank">{d.bestSellers.map((b) => <li key={b.name}><span>{b.name}</span><div><i style={{ width: `${(b.quantity / d.bestSellers[0].quantity) * 100}%` }} /></div><b>{number(b.quantity)} sold</b>{b.sales !== undefined && <small>{price(b.sales)}</small>}</li>)}</ol> : <p className="muted">No dishes sold in this period.</p>}
              </Panel>
              {can('view_inventory') && (
                <Panel title="Low stock" action={<Link to="/admin/inventory?low=1">Inventory</Link>}>
                  {d.lowStock.length ? <ul className="lines">{d.lowStock.map((i) => <li key={i._id}><span>{i.name}</span><b className="t-red">{number(i.currentStock)} {i.unit}</b><small>reorder at {number(i.threshold)}</small></li>)}</ul> : <p className="muted">Every ingredient is above its reorder level.</p>}
                </Panel>
              )}
            </div>
            <Panel title="Latest orders" flush className="mt" action={<Link to="/orders">All orders</Link>}>
              {d.recentOrders.length ? <DataTable onRow={(o) => go(`/orders/${o._id}`)} rows={d.recentOrders} columns={[
                { key: 'orderNumber', label: 'Order', render: (o) => <b>#{o.orderNumber}</b> }, { key: 'where', label: 'For', render: (o) => <>{where(o)}{o.customerName && <small>{o.customerName}</small>}</> }, { key: 'status', label: 'Status', render: (o) => <Pill s={o.status} /> },
                { key: 'pay', label: 'Payment', hide: true, render: (o) => <PayPill s={o.paymentStatus} /> }, { key: 'at', label: 'Opened', hide: true, render: (o) => `${ago(o.createdAt)}` }, ...(m ? [{ key: 'total', label: 'Total', num: true, render: (o) => money(o.total) }] : []),
              ]} /> : <Empty title="No orders yet" />}
            </Panel>
          </>
        );
      }}</Loaded>
    </>
  );
}
function OrderCounts({ d }) {
  const can = useCan();
  const dates = `/orders?from=${d.from}&to=${d.to}`;
  const rows = [['Orders opened', d.orders.total, dates], ['Open', d.orders.pending, '/orders'], ['Completed', d.orders.completed, `${dates}&status=completed`], ['Cancelled', d.orders.cancelled, `${dates}&status=cancelled`]];
  return <ul className="lines">{rows.map(([name, count, to]) => <li key={name}><span>{can('view_orders') ? <Link to={to}>{name}</Link> : name}</span><b>{count}</b></li>)}</ul>;
}
