import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { ActionIcon, Button, Group, Modal, NumberInput, Radio, SegmentedControl, Stack, Text, Textarea, TextInput } from '@mantine/core';
import { ArrowLeft, BadgePercent, CircleCheck, Gift, Printer, ReceiptText, Search, TicketPercent } from 'lucide-react';
import { useDebouncedValue } from '@mantine/hooks';
import CustomerPick from '../components/CustomerPick';
import OrderView, { BillTotals, DiscountDialog } from '../components/OrderView';
import PaymentBox from '../components/PaymentBox';
import { Empty, Loaded, PageHead, PayPill, Pill } from '../components/ui';
import { toastError, toastOk, useGet, useSend } from '../lib/data';
import { useApproval, useCan, useSettings } from '../lib/session';
import { newKey } from '../lib/api';
import { dateTime, elapsed, METHODS, money, symbol, time, today, where } from '../lib/format';
import { printBill } from '../lib/print';

function RefundDialog({ order, onClose }) {
  const approve = useApproval();
  const open = order.payments.filter((p) => p.amount - p.refunded > 0.001);
  const [f, setF] = useState({ paymentId: open[0]?._id, amount: '', reason: '', reference: '' });
  const [key] = useState(newKey);
  const send = useSend({ refresh: ['orders', 'dashboard', 'cash', 'reports'], quiet: true });
  const p = open.find((x) => x._id === f.paymentId);
  const max = p ? Math.round((p.amount - p.refunded) * 100) / 100 : 0;
  const submit = async (e) => {
    e.preventDefault();
    const done = await approve((approval) => send.mutateAsync({ url: `/orders/${order._id}/refund`, data: { ...f, amount: Number(f.amount || max), reference: f.reference || undefined, idempotencyKey: key, approval } }));
    if (done) { toastOk(done.refund.status === 'completed' ? 'Refund recorded' : 'Refund recorded. Send the money, then confirm it here.'); onClose(); }
  };
  return (
    <Modal opened onClose={onClose} title={`Refund order #${order.orderNumber}`}>
      <form onSubmit={submit}><Stack>
        <Radio.Group label="Payment to refund" value={f.paymentId} onChange={(paymentId) => setF({ ...f, paymentId, amount: '' })}><Stack gap={8} mt={6}>{open.map((x) => <Radio key={x._id} value={x._id} label={`${METHODS[x.method]}, ${money(x.amount - x.refunded)} left of ${money(x.amount)}`} />)}</Stack></Radio.Group>
        <NumberInput label="Amount" prefix={symbol()} min={0.01} max={max} decimalScale={2} value={f.amount} placeholder={String(max)} onChange={(amount) => setF({ ...f, amount })} size="md" />
        <Textarea label="Reason" value={f.reason} onChange={(e) => setF({ ...f, reason: e.currentTarget.value })} required maxLength={200} autosize minRows={2} />
        {p?.method !== 'cash' && <><TextInput label="Transfer reference" value={f.reference} onChange={(e) => setF({ ...f, reference: e.currentTarget.value })} /><Text size="sm" c="gray.7">H-smart Serve does not move card or UPI money itself. Send it from your bank or card machine. If you have not done that yet, leave the reference empty and confirm later.</Text></>}
        <Button type="submit" color="red" loading={send.isPending} disabled={!p}>Refund {money(f.amount || max)}</Button>
      </Stack></form>
    </Modal>
  );
}

function Extras({ o }) {
  const can = useCan();
  const settings = useSettings();
  const [ask, setAsk] = useState(null);
  const [value, setValue] = useState('');
  const send = useSend({ refresh: ['orders'], onSuccess: () => { setAsk(null); setValue(''); } });
  const put = (path, data) => send.mutate({ url: `/orders/${o._id}/${path}`, method: 'put', data });
  const points = o.customer?.loyaltyPoints || 0;
  return (
    <div className="extras">
      <CustomerPick value={{ customerName: o.customerName, customerPhone: o.customerPhone }} onChange={(c) => send.mutate({ url: `/orders/${o._id}`, method: 'patch', data: c.customerName ? { customerId: c.customerId, customerName: c.customerName, customerPhone: c.customerPhone || undefined } : { removeCustomer: true } })} />
      <Button variant="default" size="sm" leftSection={<BadgePercent size={16} />} onClick={() => setAsk('discount')}>Discount</Button>
      {o.customer?.discountPercent > 0 && !o.billDiscount?.fromCustomer && can('apply_discount', 'process_payment') && <Button variant="light" color="green" size="sm" leftSection={<BadgePercent size={16} />} onClick={() => put('customer-discount', {})}>Give {o.customer.discountPercent}% customer discount</Button>}
      {can('apply_discount', 'process_payment') && (o.coupon?.code ? <Button variant="default" size="sm" onClick={() => put('coupon', { code: '' })}>Remove {o.coupon.code}</Button> : <Button variant="default" size="sm" leftSection={<TicketPercent size={16} />} onClick={() => setAsk('coupon')}>Coupon</Button>)}
      {settings?.loyalty?.enabled && o.customer && (o.loyalty?.points > 0 ? <Button variant="default" size="sm" onClick={() => put('loyalty', { points: 0 })}>Remove {o.loyalty.points} points</Button> : points >= settings.loyalty.minRedeem && <Button variant="default" size="sm" leftSection={<Gift size={16} />} onClick={() => { setValue(points); setAsk('points'); }}>Use {points} points</Button>)}
      {o.serviceCharge > 0 && <Button variant="default" size="sm" onClick={() => send.mutate({ url: `/orders/${o._id}`, method: 'patch', data: { serviceChargeWaived: true } })}>Remove service charge</Button>}
      {ask === 'discount' && <DiscountDialog order={o} onClose={() => setAsk(null)} />}
      <Modal opened={['coupon', 'points'].includes(ask)} onClose={() => setAsk(null)} title={ask === 'coupon' ? 'Apply a coupon' : 'Use loyalty points'} size="sm">
        <form onSubmit={(e) => { e.preventDefault(); if (ask === 'coupon') put('coupon', { code: value }); else put('loyalty', { points: Number(value) }); }}><Stack>
          {ask === 'coupon' ? <TextInput label="Coupon code" value={value} onChange={(e) => setValue(e.currentTarget.value.toUpperCase())} required data-autofocus /> : <NumberInput label="Points to use" description={`${points} available, each worth ${money(settings?.loyalty?.pointValue)}`} min={settings?.loyalty?.minRedeem} max={points} value={value} onChange={setValue} required data-autofocus />}
          <Button type="submit" loading={send.isPending}>Apply</Button>
        </Stack></form>
      </Modal>
    </div>
  );
}

function Bill({ id }) {
  const go = useNavigate();
  const can = useCan();
  const settings = useSettings();
  const q = useGet(`/orders/${id}`);
  const [refund, setRefund] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [ref, setRef] = useState('');
  const complete = useSend({ refresh: ['orders', 'reports'], success: 'Refund confirmed', onSuccess: () => setConfirm(null) });
  const print = () => printBill(id).then((m) => m && toastOk(m)).catch(toastError);
  const paid = (o) => { if (o.invoice) { toastOk(`${o.invoiceNumber} paid`); if (settings?.receipt?.autoPrint) print(); } };
  return (
    <Loaded query={q}>{(o) => (
      <div className="bill">
        <section className="bill-sheet">
          <Button variant="subtle" size="xs" className="only-md" leftSection={<ArrowLeft size={15} />} onClick={() => go('/billing')} mb="xs">All bills</Button>
          <OrderView id={id} billing onClose={() => go('/billing')} />
          <div className="bill-foot"><BillTotals o={o} /></div>
        </section>
        <section className="bill-side">
          {o.status === 'cancelled' ? <Empty title="This order was cancelled" /> : o.invoice ? (
            <div className="paid">
              <CircleCheck size={38} strokeWidth={1.7} /><strong>{o.paymentStatus === 'paid' ? 'Paid' : o.paymentStatus === 'refunded' ? 'Refunded' : 'Part refunded'}</strong><span>{o.invoiceNumber}</span><span className="muted">{dateTime(o.paidAt)}</span>
              <ul className="lines">{o.payments.map((p) => <li key={p._id}><span>{METHODS[p.method]}{p.reference ? ` (${p.reference})` : ''}</span><b>{money(p.amount)}</b>{p.change > 0 && <small>Gave {money(p.received)}, change {money(p.change)}</small>}</li>)}
                {o.refunds.map((r) => <li key={r._id}><span>Refund by {METHODS[r.method]}</span><b className="t-red">-{money(r.amount)}</b><small>{r.reason}{r.reference ? `, ref ${r.reference}` : ''}</small>{r.status === 'awaiting_transfer' && <Button size="compact-xs" variant="light" onClick={() => { setRef(''); setConfirm(r); }}>Confirm transfer</Button>}</li>)}</ul>
              <Group grow w="100%"><Button leftSection={<Printer size={17} />} onClick={print}>Print</Button>{o.paymentStatus !== 'refunded' && can('process_refund', 'process_payment') && <Button variant="default" onClick={() => setRefund(true)}>Refund</Button>}</Group>
              <Button variant="subtle" fullWidth onClick={() => go('/billing')}>Next bill</Button>
            </div>
          ) : o.taxOverride ? <Empty title="Paid on the platform">This order is settled by the delivery platform.</Empty> : (
            <>
              <Extras o={o} />
              {can('process_payment') ? <PaymentBox key={`${o._id}-${o.total}-${o.amountPaid}`} order={o} onPaid={paid} /> : <Text>Your role can see bills but not take payment.</Text>}
              {o.payments.length > 0 && <><ul className="lines">{o.payments.filter((p) => p.amount > p.refunded).map((p) => <li key={p._id}><span>Paid by {METHODS[p.method]}</span><b>{money(p.amount - p.refunded)}</b></li>)}</ul><Button variant="subtle" size="xs" color="red" onClick={() => setRefund(true)}>Refund a part payment</Button></>}
              <Button variant="default" fullWidth leftSection={<Printer size={17} />} onClick={print}>Print bill for the guest</Button>
            </>
          )}
        </section>
        {refund && <RefundDialog order={o} onClose={() => setRefund(false)} />}
        <Modal opened={Boolean(confirm)} onClose={() => setConfirm(null)} title="Confirm the transfer" size="sm"><form onSubmit={(e) => { e.preventDefault(); complete.mutate({ url: `/orders/refunds/${confirm._id}/complete`, data: { reference: ref } }); }}><Stack><Text size="sm">Enter the reference from your bank or card machine once {money(confirm?.amount)} has been sent back.</Text><TextInput label="Reference" value={ref} onChange={(e) => setRef(e.currentTarget.value)} required data-autofocus /><Button type="submit" loading={complete.isPending}>Money has been sent</Button></Stack></form></Modal>
      </div>
    )}</Loaded>
  );
}

export default function Billing() {
  const go = useNavigate();
  const { id } = useParams();
  const [tab, setTab] = useState('due');
  const [text, setText] = useState('');
  const [find] = useDebouncedValue(text, 250);
  const q = useGet('/orders', tab === 'due' ? { open: true, limit: 100, q: find || undefined } : { status: 'completed,cancelled,pending,preparing,ready,served', from: find ? undefined : today(), limit: 60, q: find || undefined });
  const rows = (q.data?.items || []).filter((o) => (tab === 'due' ? !['paid', 'refunded', 'partially_refunded'].includes(o.paymentStatus) && o.status !== 'held' : !['pending', 'partial'].includes(o.paymentStatus)));
  return (
    <>
      <PageHead title="Billing" note={tab === 'due' && rows.length ? `${money(rows.reduce((s, o) => s + o.total - o.amountPaid, 0))} to collect` : undefined} />
      <div className={`billing ${id ? 'has-bill' : ''}`}>
        <aside className="bill-list">
          <div className="bill-list-top"><SegmentedControl fullWidth size="sm" value={tab} onChange={setTab} data={[{ value: 'due', label: 'To pay' }, { value: 'paid', label: 'Paid' }]} /><TextInput mt={8} leftSection={<Search size={15} />} placeholder="Table, order, invoice or phone" aria-label="Find a bill" value={text} onChange={(e) => setText(e.currentTarget.value)} rightSection={text && <ActionIcon size="sm" variant="subtle" color="gray" aria-label="Clear" onClick={() => setText('')}>×</ActionIcon>} /></div>
          <Loaded query={q}>{() => (rows.length ? <ul>{rows.map((o) => <li key={o._id}><button type="button" aria-current={id === o._id} onClick={() => go(`/billing/${o._id}`)}><strong>{where(o)}</strong><b>{money(tab === 'due' ? o.total - o.amountPaid : o.total)}</b><span>#{o.orderNumber}, {tab === 'due' ? elapsed(o.createdAt) : time(o.paidAt)}{o.customerName ? `, ${o.customerName}` : ''}</span>{tab === 'due' ? <Pill s={o.status} /> : <PayPill s={o.paymentStatus} />}</button></li>)}</ul> : <Empty icon={ReceiptText} title={tab === 'due' ? 'No bills waiting' : 'No paid bills today'}>{tab === 'due' ? 'Every open order has been paid.' : 'Search to find older bills.'}</Empty>)}</Loaded>
        </aside>
        <div className="bill-main">{id ? <Bill key={id} id={id} /> : <Empty icon={ReceiptText} title="Choose a bill">Pick a table or order from the list to take payment.</Empty>}</div>
      </div>
    </>
  );
}
