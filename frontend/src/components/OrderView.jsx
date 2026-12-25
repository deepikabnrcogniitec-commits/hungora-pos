import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ActionIcon, Button, Checkbox, Group, Menu, Modal, NumberInput, Select, SegmentedControl, Stack, Text, TextInput, Timeline } from '@mantine/core';
import { ArrowRightLeft, Ban, BadgePercent, Check, ChefHat, CreditCard, Ellipsis, Eye, Merge, Pencil, Play, Plus, Printer, Split } from 'lucide-react';
import { Confirm, Loaded, PayPill, Pill, VegMark } from './ui';
import { toastError, toastOk, useGet, useSend } from '../lib/data';
import { useApproval, useCan } from '../lib/session';
import { ago, dateTime, isOpen, label, METHODS, money, ORDER_TYPES, PLATFORMS, symbol, time, where } from '../lib/format';
import { previewBill, printBill, reprintKot } from '../lib/print';

const EVENTS = { created: 'Order opened', kot: 'Sent to kitchen', items_added: 'Items added', item_cancelled: 'Item cancelled', discount: 'Discount given', discount_removed: 'Discount removed', coupon: 'Coupon changed', payment: 'Payment taken', refund: 'Refund', ready: 'Food ready', served: 'Served', completed: 'Completed', cancelled: 'Cancelled', held: 'Put on hold', resumed: 'Resumed', received: 'Received from platform', accepted: 'Accepted', split: 'Bill split', merged: 'Bills merged', transfer: 'Table changed' };
const eventNote = (t) => { const d = t.detail || {}; return [d.name && `${d.quantity} ${d.name}`, d.amount && money(d.amount), d.methods?.map((m) => METHODS[m]).join(', '), d.numbers?.length && `KOT ${d.numbers.join(', ')}`, d.percent && `${d.percent}%`, d.code, d.reason, d.approvedBy && d.approvedBy !== t.byName && `approved by ${d.approvedBy}`].filter(Boolean).join(', '); };

export function DiscountDialog({ order, item, onClose }) {
  const approve = useApproval();
  const now = item ? item.discount : order.billDiscount;
  const [f, setF] = useState({ type: now?.type || 'percent', value: now?.value || '', reason: now?.reason || '' });
  const send = useSend({ refresh: ['orders'], quiet: true });
  const save = async (value) => {
    const done = await approve((approval) => send.mutateAsync({ url: `/orders/${order._id}/discount`, method: 'put', data: { itemId: item?._id, type: f.type, value, reason: f.reason, approval } }));
    if (done) onClose();
  };
  return (
    <Modal opened onClose={onClose} title={item ? `Discount on ${item.name}` : 'Discount on the bill'} size="sm">
      <form onSubmit={(e) => { e.preventDefault(); save(Number(f.value)); }}>
        <Stack>
          <SegmentedControl value={f.type} onChange={(type) => setF({ ...f, type })} data={[{ value: 'percent', label: 'Percent' }, { value: 'flat', label: 'Rupees' }]} />
          <NumberInput label={f.type === 'percent' ? 'Percent off' : 'Amount off'} prefix={f.type === 'flat' ? symbol() : ''} suffix={f.type === 'percent' ? '%' : ''} min={0} max={f.type === 'percent' ? 100 : undefined} decimalScale={2} value={f.value} onChange={(value) => setF({ ...f, value })} required data-autofocus size="md" />
          <TextInput label="Reason" value={f.reason} maxLength={120} onChange={(e) => setF({ ...f, reason: e.currentTarget.value })} required />
          <Group justify="space-between">{now?.value > 0 ? <Button variant="subtle" color="red" onClick={() => save(0)}>Remove discount</Button> : <span />}<Button type="submit" loading={send.isPending} disabled={!Number(f.value)}>Apply discount</Button></Group>
        </Stack>
      </form>
    </Modal>
  );
}

function SplitDialog({ order, onClose, onDone }) {
  const lines = order.items.filter((i) => i.kitchenStatus !== 'cancelled');
  const [qty, setQty] = useState({});
  const send = useSend({ refresh: ['orders', 'tables'], success: (d) => `New bill #${d.newOrder.orderNumber} created`, onSuccess: (d) => { onClose(); onDone?.(d); } });
  const items = Object.entries(qty).filter(([, q]) => q > 0).map(([itemId, quantity]) => ({ itemId, quantity }));
  const all = lines.every((l) => (qty[l._id] || 0) === l.quantity);
  return (
    <Modal opened onClose={onClose} title={`Split bill #${order.orderNumber}`}>
      <Text size="sm" c="gray.7" mb="sm">Choose what moves to a second bill. To share one bill between several payments, use split payment instead.</Text>
      {lines.map((l) => <Group key={l._id} className="rule" justify="space-between" py={8}><Text size="sm">{l.name} <Text span c="gray.6">of {l.quantity}</Text></Text><NumberInput aria-label={`Move ${l.name}`} w={84} min={0} max={l.quantity} clampBehavior="strict" hideControls={false} value={qty[l._id] || 0} onChange={(v) => setQty({ ...qty, [l._id]: Number(v) || 0 })} /></Group>)}
      <Button fullWidth mt="md" disabled={!items.length || all} loading={send.isPending} onClick={() => send.mutate({ url: `/orders/${order._id}/split`, data: { items } })}>{all ? 'Leave at least one item' : 'Move to a new bill'}</Button>
    </Modal>
  );
}
function MergeDialog({ order, onClose }) {
  const q = useGet('/orders', { open: true, limit: 100 });
  const [ids, setIds] = useState([]);
  const send = useSend({ refresh: ['orders', 'tables'], success: 'Bills merged', onSuccess: onClose });
  const list = q.data?.items.filter((o) => o._id !== order._id && o.type !== 'online' && o.status !== 'held') || [];
  return (
    <Modal opened onClose={onClose} title={`Merge into bill #${order.orderNumber}`}>
      <Loaded query={q}>{() => (list.length ? <Checkbox.Group value={ids} onChange={setIds}><Stack gap="xs">{list.map((o) => <Checkbox key={o._id} value={o._id} label={`#${o.orderNumber}, ${where(o)}, ${money(o.total)}`} />)}</Stack></Checkbox.Group> : <Text size="sm">There are no other open bills to merge.</Text>)}</Loaded>
      <Button fullWidth mt="md" disabled={!ids.length} loading={send.isPending} onClick={() => send.mutate({ url: `/orders/${order._id}/merge`, data: { orderIds: ids } })}>Merge bills</Button>
    </Modal>
  );
}
function TransferDialog({ order, onClose }) {
  const q = useGet('/tables');
  const [id, setId] = useState(null);
  const send = useSend({ refresh: ['orders', 'tables', 'kots'], success: 'Moved', onSuccess: onClose });
  return (
    <Modal opened onClose={onClose} title={`Move order #${order.orderNumber}`} size="sm">
      <Select label="New table" searchable value={id} onChange={setId} data={(q.data || []).filter((t) => t._id !== order.table && !t.mergedInto).map((t) => ({ value: t._id, label: `Table ${t.number}, ${t.capacity} seats (${label(t.status).toLowerCase()})` }))} data-autofocus />
      <Button fullWidth mt="md" disabled={!id} loading={send.isPending} onClick={() => send.mutate({ url: `/orders/${order._id}/transfer`, data: { tableId: id } })}>Move the order</Button>
    </Modal>
  );
}

/** Totals exactly as the server calculated them. */
export function BillTotals({ o }) {
  const row = (l, v, neg) => (v ? <div key={l}><dt>{l}</dt><dd>{neg ? '-' : ''}{money(Math.abs(v))}</dd></div> : null);
  return (
    <dl className="totals">
      {row('Items', o.subtotal)}{row('Item discounts', o.itemDiscount, true)}{row(`Discount${o.billDiscount?.type === 'percent' ? ` ${o.billDiscount.value}%` : ''}`, o.billDiscountAmount, true)}{row(`Coupon ${o.coupon?.code || ''}`, o.couponDiscount, true)}{row('Loyalty points', o.loyaltyDiscount, true)}
      {row(`Service charge ${o.serviceChargePercent}%`, o.serviceCharge)}{row('Packaging', o.packagingCharge)}{row('Delivery', o.deliveryCharge)}
      {o.taxOverride ? row('GST (platform)', o.tax) : o.igst ? row(`IGST${o.pricesIncludeTax ? ' (included)' : ''}`, o.igst) : <>{row(`CGST${o.pricesIncludeTax ? ' (included)' : ''}`, o.cgst)}{row(`SGST${o.pricesIncludeTax ? ' (included)' : ''}`, o.sgst)}</>}
      {row('Round off', o.roundOff, o.roundOff < 0)}
      <div className="totals-main"><dt>Total</dt><dd>{money(o.total)}</dd></div>
      {o.amountPaid > 0 && <div><dt>Paid</dt><dd>{money(o.amountPaid)}</dd></div>}
      {o.amountRefunded > 0 && <div><dt>Refunded</dt><dd>-{money(o.amountRefunded)}</dd></div>}
      {o.paymentStatus === 'partial' && <div className="totals-due"><dt>Still to pay</dt><dd>{money(o.total - o.amountPaid)}</dd></div>}
    </dl>
  );
}

/** Everything about one order. `billing` hides the parts the billing page already shows. */
export default function OrderView({ id, billing, onClose }) {
  const go = useNavigate();
  const can = useCan();
  const approve = useApproval();
  const q = useGet(id ? `/orders/${id}` : null);
  const [ask, setAsk] = useState(null);
  const send = useSend({ refresh: ['orders', 'tables', 'kots', 'inventory'], quiet: true });
  const act = (path, data = {}, ok) => send.mutate({ url: `/orders/${id}${path}`, data }, { onSuccess: () => ok && toastOk(ok), onError: toastError });
  const print = (fn) => fn().then((m) => m && toastOk(m)).catch(toastError);
  const preview = (o) => previewBill(o._id).then((html) => setAsk({ kind: 'preview', html })).catch(toastError);
  const close = () => setAsk(null);

  return (
    <Loaded query={q}>{(o) => {
      const open = isOpen(o) && !o.invoice;
      const edit = open && can('edit_order') && !o.taxOverride;
      const unsent = o.items.some((i) => i.kitchenStatus === 'unsent') && o.status !== 'held';
      const cooking = o.items.some((i) => !['served', 'cancelled', 'unsent'].includes(i.kitchenStatus));
      return (
        <div className="order-view">
          <div className="ov-head">
            <div><strong>{o.type === 'dine_in' ? `Table ${o.tableNumber}` : o.platform ? PLATFORMS[o.platform] || label(o.platform) : ORDER_TYPES[o.type]}</strong><span>Order #{o.orderNumber}{o.guests ? `, ${o.guests} guests` : ''}</span></div>
            <Group gap={6}><Pill s={o.status} />{!billing && <PayPill s={o.paymentStatus} />}{o.priority && <Pill tone="red">Rush</Pill>}</Group>
          </div>
          <p className="muted small">{dateTime(o.createdAt)}{isOpen(o) ? ` (${ago(o.createdAt)})` : ''}{o.waiterName ? `, ${o.waiterName}` : ''}{o.invoiceNumber ? `, invoice ${o.invoiceNumber}` : ''}</p>
          {(o.customerName || o.deliveryAddress) && <p className="small">{[o.customerName, o.customerPhone].filter(Boolean).join(', ')}{o.deliveryAddress && <><br />{o.deliveryAddress}</>}</p>}
          {o.notes && <p className="note">{o.notes}</p>}
          {o.cancelReason && o.status === 'cancelled' && <p className="note is-red">Cancelled: {o.cancelReason}</p>}

          {open && (
            <Group gap={8} className="ov-actions">
              {o.status === 'held' && edit && <Button size="sm" leftSection={<Play size={16} />} onClick={() => act('/resume', {}, 'Sent to the kitchen')}>Resume and send</Button>}
              {unsent && edit && <Button size="sm" color="gold.5" c="blue.9" leftSection={<ChefHat size={16} />} onClick={() => act('/send', {}, 'Sent to the kitchen')}>Send to kitchen</Button>}
              {edit && <Button size="sm" variant="light" leftSection={<Plus size={16} />} onClick={() => go(`/pos?order=${o._id}`)}>Add items</Button>}
              {cooking && can('edit_order') && <Button size="sm" variant="light" color="green" leftSection={<Check size={16} />} onClick={() => act('/serve', {}, 'Marked as served')}>Mark served</Button>}
              {!billing && can('view_billing') && can('process_payment') && o.status !== 'held' && <Button size="sm" leftSection={<CreditCard size={16} />} onClick={() => go(`/billing/${o._id}`)}>Bill</Button>}
              <Menu position="bottom-end" width={200} shadow="md">
                <Menu.Target><ActionIcon variant="default" size={36} aria-label="More actions"><Ellipsis size={18} /></ActionIcon></Menu.Target>
                <Menu.Dropdown>
                  {can('view_billing') && <Menu.Item leftSection={<Printer size={16} />} onClick={() => print(() => printBill(o._id))}>Print bill</Menu.Item>}
                  {can('view_billing') && <Menu.Item leftSection={<Eye size={16} />} onClick={() => preview(o)}>Preview bill</Menu.Item>}
                  {edit && <><Menu.Item leftSection={<Split size={16} />} onClick={() => setAsk({ kind: 'split' })}>Split bill</Menu.Item><Menu.Item leftSection={<Merge size={16} />} onClick={() => setAsk({ kind: 'merge' })}>Merge bills</Menu.Item>{o.type === 'dine_in' && <Menu.Item leftSection={<ArrowRightLeft size={16} />} onClick={() => setAsk({ kind: 'transfer' })}>Move to another table</Menu.Item>}</>}
                  {can('edit_order', 'cancel_order') && <Menu.Item color="red" leftSection={<Ban size={16} />} onClick={() => setAsk({ kind: 'cancel' })}>Cancel order</Menu.Item>}
                </Menu.Dropdown>
              </Menu>
            </Group>
          )}
          {!open && can('view_billing') && o.status !== 'cancelled' && <Group gap={8} className="ov-actions"><Button size="sm" variant="light" leftSection={<Printer size={16} />} onClick={() => print(() => printBill(o._id))}>Print bill</Button><Button size="sm" variant="default" leftSection={<Eye size={16} />} onClick={() => preview(o)}>Preview</Button>{!billing && can('process_refund', 'process_payment') && o.invoice && o.paymentStatus !== 'refunded' && <Button size="sm" variant="default" onClick={() => go(`/billing/${o._id}`)}>Refund</Button>}</Group>}

          <ul className="ov-lines">
            {o.items.map((i) => (
              <li key={i._id} className={i.kitchenStatus === 'cancelled' ? 'is-cancelled' : ''}>
                <b>{i.quantity}</b>
                <span><VegMark veg={i.isVeg} /> {i.name}{(i.variantName || i.modifiers.length > 0) && <small>{[i.variantName, ...i.modifiers.map((m) => m.name)].filter(Boolean).join(', ')}</small>}{i.notes && <small>“{i.notes}”</small>}{i.discount?.value > 0 && <small className="t-green">{i.discount.type === 'percent' ? `${i.discount.value}%` : money(i.discount.value)} off: {i.discount.reason}</small>}{i.cancelReason && <small className="t-red">{i.kitchenStatus === 'cancelled' ? '' : `${i.cancelledQty} `}Cancelled: {i.cancelReason}</small>}</span>
                <Pill s={i.kitchenStatus}>{i.kitchenStatus === 'pending' ? 'New' : undefined}</Pill>
                <em>{money(i.gross)}</em>
                {edit && i.kitchenStatus !== 'cancelled' ? (
                  <Menu position="bottom-end" width={180} shadow="md"><Menu.Target><ActionIcon variant="subtle" color="gray" aria-label={`Actions for ${i.name}`}><Ellipsis size={16} /></ActionIcon></Menu.Target>
                    <Menu.Dropdown>{i.kitchenStatus === 'unsent' && <Menu.Item leftSection={<Pencil size={15} />} onClick={() => setAsk({ kind: 'edit', item: i })}>Change</Menu.Item>}<Menu.Item leftSection={<BadgePercent size={15} />} onClick={() => setAsk({ kind: 'discount', item: i })}>Discount</Menu.Item><Menu.Item color="red" leftSection={<Ban size={15} />} onClick={() => setAsk({ kind: 'cancel-item', item: i })}>Cancel item</Menu.Item></Menu.Dropdown></Menu>
                ) : <span />}
              </li>
            ))}
          </ul>
          {!billing && <BillTotals o={o} />}
          {!billing && o.payments.length > 0 && <><h3 className="sub">Payments</h3><ul className="lines">{o.payments.map((p) => <li key={p._id}><span>{METHODS[p.method]}{p.reference ? ` (${p.reference})` : ''}</span><small>{dateTime(p.createdAt)}, {p.byName}</small><b>{money(p.amount)}</b></li>)}{o.refunds.map((r) => <li key={r._id}><span>Refund, {METHODS[r.method]}</span><small>{r.reason}</small><b className="t-red">-{money(r.amount)}</b></li>)}</ul></>}
          {o.kots.length > 0 && can('view_kitchen') && <><h3 className="sub">Kitchen tickets</h3><ul className="lines">{o.kots.map((k) => <li key={k._id}><span>KOT {k.number}, {k.stationName}</span><Pill s={k.status} /><Button size="compact-xs" variant="subtle" leftSection={<Printer size={13} />} onClick={() => print(() => reprintKot(k._id))}>Print</Button></li>)}</ul></>}
          {!billing && <><h3 className="sub">History</h3><Timeline bulletSize={12} lineWidth={2} active={o.timeline.length}>{o.timeline.map((t, i) => <Timeline.Item key={i} title={EVENTS[t.event] || label(t.event)}><Text size="xs" c="gray.6">{time(t.at)}, {t.byName}{eventNote(t) ? `. ${eventNote(t)}` : ''}</Text></Timeline.Item>)}</Timeline></>}

          <Modal opened={ask?.kind === 'preview'} onClose={close} title="Bill preview" size={380}>{ask?.kind === 'preview' && <Stack><iframe title={`Preview of the bill for order ${o.orderNumber}`} className="bill-preview" sandbox="allow-same-origin" srcDoc={ask.html} /><Button leftSection={<Printer size={16} />} onClick={() => { close(); print(() => printBill(o._id)); }}>Print this bill</Button></Stack>}</Modal>
          {ask?.kind === 'split' && <SplitDialog order={o} onClose={close} />}
          {ask?.kind === 'merge' && <MergeDialog order={o} onClose={close} />}
          {ask?.kind === 'transfer' && <TransferDialog order={o} onClose={close} />}
          {ask?.kind === 'discount' && <DiscountDialog order={o} item={ask.item} onClose={close} />}
          {ask?.kind === 'edit' && <EditLine order={o} item={ask.item} onClose={close} />}
          <Confirm opened={ask?.kind === 'cancel'} onClose={close} title={`Cancel order #${o.orderNumber}?`} action="Cancel order" reason onConfirm={async (reason) => { const r = await approve((approval) => send.mutateAsync({ url: `/orders/${o._id}/cancel`, data: { reason, approval } })); if (!r) return false; toastOk('Order cancelled'); onClose?.(); return true; }}>Unused ingredients go back to stock. Food already being cooked is recorded as wastage.</Confirm>
          {ask?.kind === 'cancel-item' && <CancelLine order={o} item={ask.item} onClose={close} />}
        </div>
      );
    }}</Loaded>
  );
}
function CancelLine({ order, item, onClose }) {
  const approve = useApproval();
  const [quantity, setQty] = useState(item.quantity);
  const send = useSend({ refresh: ['orders', 'tables', 'kots', 'inventory'], quiet: true });
  return (
    <Confirm opened onClose={onClose} title={`Cancel ${item.name}?`} action="Cancel item" reason onConfirm={async (reason) => Boolean(await approve((approval) => send.mutateAsync({ url: `/orders/${order._id}/items/${item._id}/cancel`, data: { quantity, reason, approval } })))}>
      {item.quantity > 1 ? <NumberInput label={`How many of ${item.quantity}?`} min={1} max={item.quantity} clampBehavior="strict" hideControls={false} value={quantity} onChange={(v) => setQty(Number(v) || 1)} /> : 'The kitchen is told straight away.'}
    </Confirm>
  );
}
function EditLine({ order, item, onClose }) {
  const [f, setF] = useState({ quantity: item.quantity, notes: item.notes });
  const send = useSend({ refresh: ['orders'], onSuccess: onClose });
  return (
    <Modal opened onClose={onClose} title={item.name} size="sm">
      <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/orders/${order._id}/items/${item._id}`, method: 'patch', data: f }); }}>
        <Stack><NumberInput label="Quantity" min={1} max={999} hideControls={false} value={f.quantity} onChange={(v) => setF({ ...f, quantity: Number(v) || 1 })} /><TextInput label="Note for the kitchen" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} /><Button type="submit" loading={send.isPending}>Save</Button></Stack>
      </form>
    </Modal>
  );
}
