import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ActionIcon, Button, Checkbox, Drawer, Group, Modal, NumberInput, SegmentedControl, Select, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { Boxes, Plus, Search, X } from 'lucide-react';
import { Confirm, DataTable, Empty, Figure, Loaded, PageHead, Pager, Panel, Pill } from '../../components/ui';
import { useGet, useSend } from '../../lib/data';
import { useCan } from '../../lib/session';
import { date, dateTime, label, money, number, plural, price, symbol } from '../../lib/format';

const CATS = ['vegetables', 'meat', 'dairy', 'grains', 'spices', 'beverages', 'packaging', 'other'];
const UNITS = ['kg', 'g', 'L', 'ml', 'pcs', 'pack', 'dozen', 'bottle'];
const MOVES = { sale: 'Used in an order', sale_return: 'Order cancelled', purchase: 'Goods received', stock_in: 'Added', stock_out: 'Taken out', adjustment: 'Stock count', wastage: 'Wastage', opening: 'Opening stock' };
const state = (i) => (i.currentStock <= 0 ? <Pill s="out">Out of stock</Pill> : i.currentStock <= i.threshold ? <Pill s="low">Low</Pill> : <Pill tone="green">In stock</Pill>);

function StockForm({ i, onClose }) {
  const suppliers = useGet('/inventory/suppliers').data || [];
  const [f, setF] = useState({ name: i.name || '', unit: i.unit || 'kg', category: i.category || 'vegetables', threshold: i.threshold ?? '', reorderQuantity: i.reorderQuantity || '', price: i.price ?? '', supplierRef: i.supplierRef?._id || null, sku: i.sku || '', currentStock: '' });
  const send = useSend({ refresh: ['inventory'], success: 'Saved', onSuccess: onClose });
  const n = (k) => ({ value: f[k], onChange: (v) => setF({ ...f, [k]: v }) });
  return (
    <Modal opened onClose={onClose} title={i._id ? `Edit ${i.name}` : 'Add an ingredient'}><form onSubmit={(e) => { e.preventDefault(); const { currentStock, ...rest } = f; send.mutate({ url: `/inventory${i._id ? `/${i._id}` : ''}`, method: i._id ? 'put' : 'post', data: { ...rest, threshold: Number(f.threshold) || 0, reorderQuantity: Number(f.reorderQuantity) || 0, price: Number(f.price) || 0, ...(!i._id && { currentStock: Number(currentStock) || 0 }) } }); }}><Stack>
      <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} required data-autofocus />
      <Group grow><Select label="Counted in" allowDeselect={false} data={UNITS} {...n('unit')} /><Select label="Type" allowDeselect={false} data={CATS.map((c) => ({ value: c, label: label(c) }))} {...n('category')} /></Group>
      <Group grow>{!i._id && <NumberInput label="In stock now" min={0} decimalScale={3} suffix={` ${f.unit}`} {...n('currentStock')} />}<NumberInput label="Cost per unit" prefix={symbol()} min={0} decimalScale={2} {...n('price')} /></Group>
      <Group grow><NumberInput label="Warn when at or below" min={0} decimalScale={3} suffix={` ${f.unit}`} {...n('threshold')} /><NumberInput label="Usual order size" min={0} decimalScale={3} suffix={` ${f.unit}`} {...n('reorderQuantity')} /></Group>
      <Group grow><Select label="Supplier" clearable searchable data={suppliers.map((s) => ({ value: s._id, label: s.name }))} {...n('supplierRef')} /><TextInput label="Item code" value={f.sku} onChange={(e) => setF({ ...f, sku: e.currentTarget.value })} /></Group>
      <Button type="submit" loading={send.isPending}>Save</Button>
    </Stack></form></Modal>
  );
}
function MoveForm({ i, onClose }) {
  const [f, setF] = useState({ type: 'adjustment', quantity: '', reason: '' });
  const send = useSend({ refresh: ['inventory'], success: 'Stock updated', onSuccess: onClose });
  const count = f.type === 'adjustment';
  return (
    <Modal opened onClose={onClose} title={`Update ${i.name}`} size="sm"><form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/inventory/${i._id}/move`, data: { type: f.type, reason: f.reason, ...(count ? { countedStock: Number(f.quantity) } : { quantity: Number(f.quantity) }) } }); }}><Stack>
      <Select label="What happened" allowDeselect={false} value={f.type} onChange={(type) => setF({ ...f, type })} data={[{ value: 'adjustment', label: 'I counted the stock' }, { value: 'stock_in', label: 'Added stock' }, { value: 'stock_out', label: 'Took stock out' }, { value: 'wastage', label: 'Wasted or spoiled' }]} />
      <Text size="sm">The system shows {number(i.currentStock)} {i.unit}.</Text>
      <NumberInput label={count ? 'Counted amount' : 'Quantity'} min={0} decimalScale={3} suffix={` ${i.unit}`} value={f.quantity} onChange={(quantity) => setF({ ...f, quantity })} required data-autofocus size="md" />
      <TextInput label="Reason" placeholder={count ? 'Evening count' : f.type === 'wastage' ? 'Spoiled' : ''} value={f.reason} onChange={(e) => setF({ ...f, reason: e.currentTarget.value })} required />
      <Button type="submit" loading={send.isPending}>Save</Button>
    </Stack></form></Modal>
  );
}
function Detail({ id, onEdit, onMove, onClose }) {
  const can = useCan();
  const q = useGet(`/inventory/${id}`);
  const log = useGet('/inventory/movements', { inventory: id, limit: 40 });
  const [ask, setAsk] = useState(false);
  const send = useSend({ refresh: ['inventory'] });
  return (
    <Loaded query={q}>{(i) => <Stack>
      <Group justify="space-between"><Text fw={600} fz="lg">{i.name}</Text>{state(i)}</Group>
      <div className="figures"><Figure name="In stock" value={`${number(i.currentStock)} ${i.unit}`} /><Figure name="Average cost" value={money(i.price)} /><Figure name="Value" value={price(Math.max(0, i.currentStock) * i.price)} /></div>
      {can('manage_inventory') && <Group gap={8}><Button size="xs" onClick={() => onMove(i)}>Update stock</Button><Button size="xs" variant="light" onClick={() => onEdit(i)}>Edit</Button><Button size="xs" variant="subtle" color="red" onClick={() => setAsk(true)}>Remove</Button></Group>}
      {i.usedIn.length > 0 && <div><h3 className="sub">Used in</h3><Text size="sm">{i.usedIn.map((u) => `${u.name} (${number(u.quantity)} ${i.unit})`).join(', ')}</Text></div>}
      {i.batches.length > 0 && <div><h3 className="sub">Batches</h3><ul className="lines">{i.batches.map((b) => <li key={b._id}><span>{b.batchNo || 'Batch'}</span><small>{b.expiryDate ? `expires ${date(b.expiryDate)}` : 'no expiry date'}</small><b>{number(b.remaining)} {i.unit}</b></li>)}</ul></div>}
      <div><h3 className="sub">Movements</h3><ul className="lines">{log.data?.items.map((m) => <li key={m._id}><span>{MOVES[m.type] || label(m.type)}</span><small>{dateTime(m.createdAt)}{m.refLabel || m.reason ? `, ${m.refLabel || m.reason}` : ''}</small><b className={m.quantity < 0 ? 't-red' : 't-green'}>{m.quantity > 0 ? '+' : ''}{number(m.quantity)}</b></li>)}</ul></div>
      <Confirm opened={ask} onClose={() => setAsk(false)} title={`Remove ${i.name}?`} action="Remove" onConfirm={() => send.mutateAsync({ url: `/inventory/${id}`, method: 'delete' }).then(() => { onClose(); return true; }, () => false)}>Its movement history is kept for reports.</Confirm>
    </Stack>}</Loaded>
  );
}
function Stock() {
  const can = useCan();
  const [query] = useSearchParams();
  const [f, setF] = useState({ q: '', category: null, low: query.get('low') === '1' });
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const [move, setMove] = useState(null);
  const stats = useGet('/inventory/stats').data;
  const q = useGet('/inventory');
  const text = f.q.toLowerCase();
  return (
    <>
      {stats && <div className="figures"><Figure name="Ingredients" value={stats.totalItems} /><Figure name="Low or out" value={stats.lowStock} tone={stats.lowStock ? 'red' : undefined} /><Figure name="Expiring soon" value={stats.expiring} tone={stats.expiring ? 'gold' : undefined} /><Figure name="Stock value" value={price(stats.stockValue)} /></div>}
      <div className="toolbar"><TextInput leftSection={<Search size={16} />} placeholder="Ingredient" aria-label="Search ingredients" value={f.q} onChange={(e) => setF({ ...f, q: e.currentTarget.value })} /><Select aria-label="Type" placeholder="All types" clearable w={150} value={f.category} onChange={(category) => setF({ ...f, category })} data={CATS.map((c) => ({ value: c, label: label(c) }))} /><Checkbox label="Low stock only" checked={f.low} onChange={(e) => setF({ ...f, low: e.currentTarget.checked })} /><div className="grow" />{can('manage_inventory') && <Button leftSection={<Plus size={16} />} onClick={() => setForm({})}>Add ingredient</Button>}</div>
      <Panel flush><Loaded query={q} empty={<Empty icon={Boxes} title="No ingredients yet">Add ingredients, then link them to dishes as recipes.</Empty>}>{(rows) => <DataTable onRow={(i) => setOpen(i._id)} rows={rows.filter((i) => (!text || i.name.toLowerCase().includes(text)) && (!f.category || i.category === f.category) && (!f.low || i.isLowStock))} columns={[
        { key: 'name', label: 'Ingredient', render: (i) => <><b>{i.name}</b><small>{i.supplierRef?.name || i.supplier}</small></> }, { key: 'category', label: 'Type', hide: true, render: (i) => label(i.category) }, { key: 's', label: 'In stock', num: true, render: (i) => `${number(i.currentStock)} ${i.unit}` }, { key: 't', label: 'Warn at', num: true, hide: true, render: (i) => `${number(i.threshold)} ${i.unit}` }, { key: 'c', label: 'Avg cost', num: true, hide: true, render: (i) => money(i.price) }, { key: 'st', label: 'Status', render: state },
        { key: 'x', label: '', render: (i) => can('manage_inventory') && <Button size="compact-sm" variant="light" onClick={(e) => { e.stopPropagation(); setMove(i); }}>Update</Button> },
      ]} />}</Loaded></Panel>
      <Drawer opened={Boolean(open)} onClose={() => setOpen(null)} position="right" size={440} title="Ingredient">{open && <Detail id={open} onEdit={setForm} onMove={setMove} onClose={() => setOpen(null)} />}</Drawer>
      {form && <StockForm i={form} onClose={() => setForm(null)} />}{move && <MoveForm i={move} onClose={() => setMove(null)} />}
    </>
  );
}

function PurchaseForm({ po, kind, onClose }) {
  const stock = useGet('/inventory').data || [];
  const suppliers = useGet('/inventory/suppliers').data || [];
  const receiving = kind === 'receive';
  const [f, setF] = useState({ supplier: po?.supplier || null, supplierInvoice: '', expectedOn: po?.expectedOn?.slice(0, 10) || '', notes: '', items: po ? po.items.filter((i) => !receiving || i.quantity > i.received).map((i) => ({ inventory: i.inventory, quantity: receiving ? Math.round((i.quantity - i.received) * 1000) / 1000 : i.quantity, unitCost: i.unitCost, taxPercent: i.taxPercent, expiryDate: '', batchNo: '' })) : [{ inventory: null, quantity: '', unitCost: '', taxPercent: 0, expiryDate: '', batchNo: '' }] });
  const send = useSend({ refresh: ['inventory'], success: receiving ? 'Goods received and stock updated' : 'Purchase order saved', onSuccess: onClose });
  const row = (i, v) => setF({ ...f, items: v ? f.items.map((x, j) => (j === i ? { ...x, ...v } : x)) : f.items.filter((_, j) => j !== i) });
  const unit = (id) => stock.find((s) => s._id === id)?.unit || '';
  const total = f.items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitCost) || 0) * (1 + (Number(i.taxPercent) || 0) / 100), 0);
  const save = (placeOrder) => {
    const items = f.items.map((i) => ({ inventory: i.inventory, quantity: Number(i.quantity), unitCost: Number(i.unitCost) || 0, taxPercent: Number(i.taxPercent) || 0, ...(receiving && { batchNo: i.batchNo || undefined, expiryDate: i.expiryDate || null }) }));
    if (receiving) send.mutate({ url: '/inventory/purchases', data: { purchaseOrder: po?._id, supplier: f.supplier, supplierInvoice: f.supplierInvoice, notes: f.notes, items } });
    else send.mutate({ url: `/inventory/purchase-orders${po ? `/${po._id}` : ''}`, method: po ? 'put' : 'post', data: { supplier: f.supplier, expectedOn: f.expectedOn || null, notes: f.notes, items, placeOrder } });
  };
  return (
    <Modal opened onClose={onClose} size="xl" title={receiving ? (po ? `Receive goods for order ${po.number}` : 'Receive goods') : po ? `Purchase order ${po.number}` : 'New purchase order'}><form onSubmit={(e) => { e.preventDefault(); save(true); }}><Stack>
      <Group grow><Select label="Supplier" searchable value={f.supplier} onChange={(supplier) => setF({ ...f, supplier })} data={suppliers.map((s) => ({ value: s._id, label: s.name }))} disabled={Boolean(po && receiving)} required={!receiving} />{receiving ? <TextInput label="Supplier invoice number" value={f.supplierInvoice} onChange={(e) => setF({ ...f, supplierInvoice: e.currentTarget.value })} /> : <TextInput type="date" label="Expected on" value={f.expectedOn} onChange={(e) => setF({ ...f, expectedOn: e.currentTarget.value })} />}</Group>
      <div className="table-wrap"><table className="lines-form"><thead><tr><th>Ingredient</th><th>Quantity</th><th>Cost each</th><th>GST</th>{receiving && <><th>Batch</th><th>Expires</th></>}<th /></tr></thead><tbody>{f.items.map((i, k) => <tr key={k}>
        <td><Select aria-label="Ingredient" searchable value={i.inventory} onChange={(v) => row(k, { inventory: v, unitCost: i.unitCost || stock.find((s) => s._id === v)?.price || '' })} data={stock.map((s) => ({ value: s._id, label: s.name }))} disabled={Boolean(po && receiving)} required miw={150} /></td><td><NumberInput aria-label="Quantity" w={100} min={0} decimalScale={3} suffix={` ${unit(i.inventory)}`} value={i.quantity} onChange={(quantity) => row(k, { quantity })} required /></td><td><NumberInput aria-label="Cost each" w={96} prefix={symbol()} min={0} decimalScale={2} value={i.unitCost} onChange={(unitCost) => row(k, { unitCost })} required /></td><td><NumberInput aria-label="GST percent" w={68} suffix="%" min={0} max={100} value={i.taxPercent} onChange={(taxPercent) => row(k, { taxPercent })} /></td>
        {receiving && <><td><TextInput aria-label="Batch number" w={90} value={i.batchNo} onChange={(e) => row(k, { batchNo: e.currentTarget.value })} /></td><td><TextInput type="date" aria-label="Expiry date" w={140} value={i.expiryDate} onChange={(e) => row(k, { expiryDate: e.currentTarget.value })} /></td></>}
        <td><ActionIcon variant="subtle" color="red" disabled={f.items.length === 1} onClick={() => row(k, null)} aria-label="Remove line"><X size={16} /></ActionIcon></td></tr>)}</tbody></table></div>
      <Group justify="space-between">{!(po && receiving) ? <Button size="xs" variant="light" onClick={() => setF({ ...f, items: [...f.items, { inventory: null, quantity: '', unitCost: '', taxPercent: 0, expiryDate: '', batchNo: '' }] })}>Add line</Button> : <span />}<Text fw={600}>Total {money(total)}</Text></Group>
      <TextInput label="Notes" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} />
      <Group justify="flex-end">{!receiving && <Button variant="default" onClick={() => save(false)} disabled={!f.supplier || f.items.some((i) => !i.inventory || !Number(i.quantity))}>Save as draft</Button>}<Button type="submit" loading={send.isPending} disabled={f.items.some((i) => !i.inventory || !Number(i.quantity))}>{receiving ? 'Add to stock' : 'Place order'}</Button></Group>
    </Stack></form></Modal>
  );
}
function Purchases() {
  const [view, setView] = useState('orders');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState(null);
  const pos = useGet(view === 'orders' ? '/inventory/purchase-orders' : null, { page });
  const got = useGet(view === 'received' ? '/inventory/purchases' : null, { page });
  const send = useSend({ refresh: ['inventory'] });
  return (
    <>
      <div className="toolbar"><SegmentedControl value={view} onChange={(v) => { setView(v); setPage(1); }} data={[{ value: 'orders', label: 'Purchase orders' }, { value: 'received', label: 'Goods received' }]} /><div className="grow" /><Button variant="default" onClick={() => setForm({ kind: 'receive' })}>Receive without an order</Button><Button leftSection={<Plus size={16} />} onClick={() => setForm({ kind: 'po' })}>New purchase order</Button></div>
      <Panel flush>{view === 'orders' ? <Loaded query={pos} empty={<Empty title="No purchase orders yet" />}>{(d) => <><DataTable rows={d.items} columns={[{ key: 'number', label: 'Order', render: (p) => <><b>PO {p.number}</b><small>{date(p.createdAt)}</small></> }, { key: 'supplierName', label: 'Supplier' }, { key: 'i', label: 'Items', hide: true, render: (p) => p.items.map((i) => `${i.name} ${number(i.quantity)} ${i.unit}`).join(', ') }, { key: 'status', label: 'Status', render: (p) => <Pill s={p.status}>{p.status === 'partial' ? 'Part received' : undefined}</Pill> }, { key: 'total', label: 'Total', num: true, render: (p) => money(p.total) },
        { key: 'x', label: '', render: (p) => <Group gap={6} justify="flex-end" wrap="nowrap">{['ordered', 'partial'].includes(p.status) && <Button size="compact-sm" onClick={() => setForm({ kind: 'receive', po: p })}>Receive</Button>}{p.status === 'draft' && <Button size="compact-sm" variant="light" onClick={() => setForm({ kind: 'po', po: p })}>Open</Button>}{['draft', 'ordered'].includes(p.status) && <Button size="compact-sm" variant="subtle" color="red" onClick={() => send.mutate({ url: `/inventory/purchase-orders/${p._id}/cancel` })}>Cancel</Button>}</Group> }]} /><Pager data={d} page={page} onPage={setPage} what="order" /></>}</Loaded>
        : <Loaded query={got} empty={<Empty title="Nothing received yet" />}>{(d) => <><DataTable rows={d.items} columns={[{ key: 'number', label: 'Receipt', render: (p) => <><b>GRN {p.number}</b><small>{dateTime(p.receivedAt)}</small></> }, { key: 'supplierName', label: 'Supplier' }, { key: 'supplierInvoice', label: 'Invoice', hide: true }, { key: 'i', label: 'Items', render: (p) => p.items.map((i) => `${i.name} ${number(i.quantity)} ${i.unit}`).join(', ') }, { key: 'total', label: 'Total', num: true, render: (p) => money(p.total) }]} /><Pager data={d} page={page} onPage={setPage} what="receipt" /></>}</Loaded>}</Panel>
      {form && <PurchaseForm {...form} onClose={() => setForm(null)} />}
    </>
  );
}
function Suppliers() {
  const can = useCan();
  const q = useGet('/inventory/suppliers', { all: true });
  const [f, setF] = useState(null);
  const send = useSend({ refresh: ['inventory'], success: 'Supplier saved', onSuccess: () => setF(null) });
  const bind = (k) => ({ value: f[k] || '', onChange: (e) => setF({ ...f, [k]: e.currentTarget.value }) });
  const edit = can('manage_purchases');
  return (
    <>
      <div className="toolbar"><div className="grow" />{edit && <Button leftSection={<Plus size={16} />} onClick={() => setF({ name: '' })}>Add supplier</Button>}</div>
      <Panel flush><Loaded query={q} empty={<Empty title="No suppliers yet" />}>{(rows) => <DataTable rows={rows} onRow={edit ? setF : undefined} columns={[{ key: 'name', label: 'Supplier', render: (s) => <><b>{s.name}</b><small>{s.contactPerson}</small></> }, { key: 'phone', label: 'Phone' }, { key: 'gstin', label: 'GSTIN', hide: true }, { key: 'd', label: 'Payment terms', hide: true, render: (s) => (s.paymentTermsDays ? plural(s.paymentTermsDays, 'day') : 'On delivery') }, { key: 'a', label: 'Status', render: (s) => <Pill tone={s.isActive ? 'green' : 'gray'}>{s.isActive ? 'Active' : 'Not used'}</Pill> }]} />}</Loaded></Panel>
      <Modal opened={Boolean(f)} onClose={() => setF(null)} title={f?._id ? 'Edit supplier' : 'Add a supplier'}>{f && <form onSubmit={(e) => { e.preventDefault(); const d = Object.fromEntries(['name', 'contactPerson', 'phone', 'email', 'gstin', 'address', 'notes'].map((k) => [k, f[k] || ''])); send.mutate({ url: `/inventory/suppliers${f._id ? `/${f._id}` : ''}`, method: f._id ? 'put' : 'post', data: { ...d, paymentTermsDays: Number(f.paymentTermsDays) || 0, isActive: f.isActive !== false } }); }}><Stack>
        <TextInput label="Name" {...bind('name')} required data-autofocus /><Group grow><TextInput label="Contact person" {...bind('contactPerson')} /><TextInput label="Phone" {...bind('phone')} /></Group><Group grow><TextInput label="Email" type="email" {...bind('email')} /><TextInput label="GSTIN" {...bind('gstin')} /></Group><TextInput label="Address" {...bind('address')} /><NumberInput label="Payment due after" suffix=" days" min={0} max={365} value={f.paymentTermsDays || ''} onChange={(paymentTermsDays) => setF({ ...f, paymentTermsDays })} />{f._id && <Checkbox label="Still used" checked={f.isActive !== false} onChange={(e) => setF({ ...f, isActive: e.currentTarget.checked })} />}<Button type="submit" loading={send.isPending}>Save supplier</Button>
      </Stack></form>}</Modal>
    </>
  );
}
function Expiring() {
  const can = useCan();
  const [days, setDays] = useState('7');
  const q = useGet('/inventory/expiring', { days });
  const [ask, setAsk] = useState(null);
  const send = useSend({ refresh: ['inventory'], success: 'Written off as wastage' });
  return (
    <>
      <div className="toolbar"><Select aria-label="Period" allowDeselect={false} value={days} onChange={setDays} data={[['0', 'Already expired'], ['3', 'Next 3 days'], ['7', 'Next 7 days'], ['30', 'Next 30 days']].map(([value, l]) => ({ value, label: l }))} /></div>
      <Panel flush><Loaded query={q} empty={<Empty title="Nothing expires in this period">Add an expiry date when you receive goods to see it here.</Empty>}>{(rows) => <DataTable rows={rows} columns={[{ key: 'n', label: 'Ingredient', render: (b) => <><b>{b.inventory?.name}</b><small>{b.batchNo}</small></> }, { key: 'r', label: 'Left', num: true, render: (b) => `${number(b.remaining)} ${b.inventory?.unit}` }, { key: 'v', label: 'Value', num: true, render: (b) => money(b.value) }, { key: 'e', label: 'Expires', render: (b) => <Pill tone={b.expired ? 'red' : 'gold'}>{date(b.expiryDate)}</Pill> }, { key: 'x', label: '', render: (b) => can('manage_inventory') && <Button size="compact-sm" variant="light" color="red" onClick={() => setAsk(b)}>Write off</Button> }]} />}</Loaded></Panel>
      <Confirm opened={Boolean(ask)} onClose={() => setAsk(null)} title={`Write off ${ask?.inventory?.name}?`} action="Write off" onConfirm={() => send.mutateAsync({ url: `/inventory/batches/${ask._id}/write-off` }).then(() => true, () => false)}>{number(ask?.remaining)} {ask?.inventory?.unit} is recorded as wastage and leaves your stock.</Confirm>
    </>
  );
}
export default function Inventory() {
  const can = useCan();
  return (
    <><PageHead title="Inventory" /><Tabs defaultValue="stock" keepMounted={false}><Tabs.List mb="md"><Tabs.Tab value="stock">Stock</Tabs.Tab>{can('manage_purchases') && <Tabs.Tab value="purchases">Purchases</Tabs.Tab>}<Tabs.Tab value="suppliers">Suppliers</Tabs.Tab><Tabs.Tab value="expiring">Expiry</Tabs.Tab></Tabs.List>
      <Tabs.Panel value="stock"><Stock /></Tabs.Panel><Tabs.Panel value="purchases"><Purchases /></Tabs.Panel><Tabs.Panel value="suppliers"><Suppliers /></Tabs.Panel><Tabs.Panel value="expiring"><Expiring /></Tabs.Panel></Tabs></>
  );
}
