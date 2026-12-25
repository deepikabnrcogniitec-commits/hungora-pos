import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ActionIcon, Alert, Button, Checkbox, CopyButton, FileButton, Group, Modal, MultiSelect, NumberInput, PasswordInput, Radio, SegmentedControl, Select, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { Plus, X } from 'lucide-react';
import { DataTable, Empty, Loaded, PageHead, Panel, Pill } from '../../components/ui';
import { toastError, toastOk, useGet, useSend } from '../../lib/data';
import { useCan } from '../../lib/session';
import { fileUrl } from '../../lib/api';
import { ago, CURRENCIES, dateTime, ORDER_TYPES, symbol } from '../../lib/format';

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** Local copy of some settings sections, saved together. */
function useForm(start, url = '/settings') {
  const [f, setF] = useState(start);
  const send = useSend({ refresh: ['settings'], success: 'Settings saved' });
  const set = (section, v) => setF((x) => ({ ...x, [section]: v && typeof v === 'object' && !Array.isArray(v) ? { ...x[section], ...v } : v }));
  return {
    f, set, setF, busy: send.isPending,
    save: (data = f) => send.mutate({ url, method: 'put', data }),
    sw: (section, key, label, description) => <Switch key={`${section}.${key}`} label={label} description={description} checked={Boolean(f[section][key])} onChange={(e) => set(section, { [key]: e.currentTarget.checked })} />,
    tx: (section, key, label, rest) => <TextInput label={label} value={f[section][key] || ''} onChange={(e) => set(section, { [key]: e.currentTarget.value })} {...rest} />,
    no: (section, key, label, rest) => <NumberInput label={label} min={0} value={f[section][key]} onChange={(v) => set(section, { [key]: v === '' ? 0 : v })} {...rest} />,
  };
}
const Form = ({ title, form, onSave, children }) => <Panel title={title}><form onSubmit={(e) => { e.preventDefault(); if (onSave) onSave(); else form.save(); }}><Stack maw={640}>{children}<Group><Button type="submit" loading={form.busy}>Save changes</Button></Group></Stack></form></Panel>;
const omit = (o = {}, keys) => Object.fromEntries(keys.map((k) => [k, o[k] ?? '']));
const ADDRESS = ['line1', 'line2', 'city', 'state', 'stateCode', 'pincode'];
const Address = ({ form }) => <><Group grow>{form.tx('address', 'line1', 'Address')}{form.tx('address', 'line2', 'Area')}</Group><Group grow>{form.tx('address', 'city', 'City')}{form.tx('address', 'state', 'State')}</Group><Group grow>{form.tx('address', 'stateCode', 'GST state code', { maxLength: 2, placeholder: '27' })}{form.tx('address', 'pincode', 'PIN code')}</Group></>;

function Profile({ s }) {
  const r = s.restaurantProfile;
  const form = useForm({ r: { ...omit(r, ['name', 'legalName', 'phone', 'email', 'website', 'gstin', 'fssai']), currency: r.currency || 'INR' }, address: omit(r.address, ADDRESS) }, '/settings/restaurant');
  const logo = useSend({ refresh: ['settings'], success: 'Logo saved' });
  return (
    <Stack>
      <Panel title="Logo"><Group>{r.logoUrl ? <img src={fileUrl(r.logoUrl)} alt={`${r.name} logo`} className="logo-now" /> : <Text size="sm" c="gray.6">Your logo prints on bills. The Hungora mark is used until you add one.</Text>}<FileButton accept="image/png,image/jpeg,image/webp" onChange={(file) => { if (file) { const d = new FormData(); d.append('file', file); logo.mutate({ url: '/settings/logo', data: d }); } }}>{(p) => <Button {...p} variant="light" loading={logo.isPending}>{r.logoUrl ? 'Change logo' : 'Upload logo'}</Button>}</FileButton></Group></Panel>
      <Form title="Restaurant details" form={form} onSave={() => form.save({ ...form.f.r, address: form.f.address })}>
        <Group grow>{form.tx('r', 'name', 'Restaurant name', { required: true })}{form.tx('r', 'legalName', 'Registered name')}</Group><Group grow>{form.tx('r', 'phone', 'Phone')}{form.tx('r', 'email', 'Email', { type: 'email' })}</Group>
        <Address form={form} /><Group grow>{form.tx('r', 'gstin', 'GSTIN', { maxLength: 15 })}{form.tx('r', 'fssai', 'FSSAI licence')}</Group><Group grow align="flex-start">{form.tx('r', 'website', 'Website')}<Select label="Currency" description="Fixed after the first payment. GST and UPI codes are for rupees." allowDeselect={false} searchable value={form.f.r.currency} onChange={(currency) => form.set('r', { ...form.f.r, currency })} data={Object.entries(CURRENCIES).map(([value, [, name]]) => ({ value, label: `${name} (${value})` }))} /></Group>
      </Form>
    </Stack>
  );
}
function Tax({ s }) {
  const form = useForm({ tax: s.tax, serviceCharge: s.serviceCharge, charges: s.charges, rounding: s.rounding, discounts: s.discounts, numbering: s.numbering });
  const { f, set } = form;
  const rule = (i, v) => set('tax', { rules: v ? f.tax.rules.map((r, j) => (j === i ? { ...r, ...v } : r)) : f.tax.rules.filter((_, j) => j !== i) });
  return (
    <Form title="Taxes and charges" form={form}>
      {form.sw('tax', 'enabled', 'Charge GST')}{form.sw('tax', 'pricesIncludeTax', 'Menu prices already include GST')}
      <div><Text size="sm" fw={500} mb={6}>GST rates</Text>{f.tax.rules.map((r, i) => <Group key={r._id || i} gap={8} mb={6} wrap="nowrap"><TextInput aria-label="Rate name" value={r.name} onChange={(e) => rule(i, { name: e.currentTarget.value })} required style={{ flex: 1 }} /><NumberInput aria-label="Rate" suffix="%" min={0} max={100} decimalScale={2} w={90} value={r.rate} onChange={(rate) => rule(i, { rate: rate === '' ? 0 : rate })} /><Radio label="Default" name="default-tax" checked={r.isDefault} onChange={() => set('tax', { rules: f.tax.rules.map((x, j) => ({ ...x, isDefault: j === i })) })} /><ActionIcon variant="subtle" color="red" disabled={r.isDefault} aria-label="Remove rate" onClick={() => rule(i, null)}><X size={16} /></ActionIcon></Group>)}<Button size="xs" variant="light" onClick={() => set('tax', { rules: [...f.tax.rules, { name: '', rate: 0, isDefault: false }] })}>Add rate</Button><Text size="xs" c="gray.6" mt={6}>Ask your accountant which rate applies to you. The rate is split equally into CGST and SGST.</Text></div>
      {form.sw('serviceCharge', 'enabled', 'Service charge', 'Consumer rules in India say guests may refuse it, so staff can remove it from any bill.')}
      {f.serviceCharge.enabled && <><Group grow>{form.no('serviceCharge', 'percent', 'Service charge', { suffix: '%', max: 100 })}<MultiSelect label="Applies to" value={f.serviceCharge.appliesTo} onChange={(appliesTo) => set('serviceCharge', { appliesTo })} data={['dine_in', 'takeaway', 'delivery'].map((v) => ({ value: v, label: ORDER_TYPES[v] }))} /></Group>{form.sw('serviceCharge', 'taxable', 'Charge GST on the service charge')}</>}
      <Group grow>{form.no('charges', 'packaging', 'Packaging, each takeaway or delivery', { prefix: symbol(), decimalScale: 2 })}{form.no('charges', 'delivery', 'Delivery charge', { prefix: symbol(), decimalScale: 2 })}</Group>
      <Group grow><Select label="Round the total" allowDeselect={false} value={f.rounding} onChange={(v) => set('rounding', v)} data={[{ value: 'nearest_rupee', label: 'To the nearest rupee' }, { value: 'none', label: 'Do not round' }]} />{form.no('discounts', 'maxPercentWithoutApproval', 'Discount staff can give alone', { suffix: '%', max: 100 })}</Group>
      <Group grow>{form.tx('numbering', 'invoicePrefix', 'Invoice prefix', { maxLength: 8 })}{form.tx('numbering', 'orderPrefix', 'Order number prefix', { maxLength: 8 })}</Group>
    </Form>
  );
}
function Payments({ s }) {
  const form = useForm({ payments: omit(s.payments, ['cash', 'card', 'upi', 'upiId', 'upiName']), loyalty: s.loyalty });
  return (
    <Form title="Payments and loyalty" form={form}>
      <Group>{form.sw('payments', 'cash', 'Cash')}{form.sw('payments', 'upi', 'UPI')}{form.sw('payments', 'card', 'Card')}</Group>
      <Group grow>{form.tx('payments', 'upiId', 'UPI ID', { placeholder: 'name@bank' })}{form.tx('payments', 'upiName', 'Name shown to the guest')}</Group>
      <Alert color="blue">The QR code fills in the bill amount. The app cannot see your bank account, so staff must check that the money has arrived before confirming.</Alert>
      {form.sw('loyalty', 'enabled', 'Loyalty points')}
      {form.f.loyalty.enabled && <Group grow align="flex-end">{form.no('loyalty', 'pointsPer100', `Points for each ${symbol()}100`)}{form.no('loyalty', 'pointValue', 'One point is worth', { prefix: symbol(), decimalScale: 2 })}{form.no('loyalty', 'minRedeem', 'Fewest points to use')}</Group>}
    </Form>
  );
}
function Service({ s }) {
  const form = useForm({ kitchen: s.kitchen, tables: s.tables, inventory: s.inventory, notifications: s.notifications, day: s.day });
  return (
    <Form title="Kitchen and service" form={form}>
      {form.sw('kitchen', 'trackStatus', 'Kitchen updates each ticket on screen', 'Turn off if your kitchen works only from paper. Orders then finish when they are paid.')}
      <Group grow>{form.no('kitchen', 'warnMinutes', 'Ticket turns amber after', { suffix: ' min', min: 1 })}{form.no('kitchen', 'lateMinutes', 'Ticket turns red after', { suffix: ' min', min: 1 })}</Group>
      {form.sw('tables', 'cleaningAfterPayment', 'Mark tables for cleaning after payment')}{form.sw('inventory', 'allowNegativeStock', 'Keep selling when recorded stock runs out')}
      {form.no('inventory', 'expiryAlertDays', 'Warn before ingredients expire', { suffix: ' days', w: 240 })}
      <div><Text size="sm" fw={500} mb={6}>Notifications</Text><Stack gap={8}>{form.sw('notifications', 'newOrder', 'New online orders')}{form.sw('notifications', 'kitchenReady', 'Food ready')}{form.sw('notifications', 'payment', 'Payments and refunds')}{form.sw('notifications', 'lowStock', 'Low stock and expiry')}{form.sw('notifications', 'sound', 'Play sounds')}</Stack></div>
      <Select label="Business day starts at" description="Sales after midnight count towards the day before, until this time" w={300} allowDeselect={false} value={String(form.f.day.startHour)} onChange={(v) => form.set('day', { startHour: Number(v) })} data={Array.from({ length: 9 }, (_, h) => ({ value: String(h), label: h ? `${h} am` : 'Midnight' }))} />
    </Form>
  );
}
function Hours({ s }) {
  const form = useForm({ businessHours: s.businessHours });
  const day = (i, v) => form.set('businessHours', form.f.businessHours.map((d, j) => (j === i ? { ...d, ...v } : d)));
  return <Form title="Opening hours" form={form}>{form.f.businessHours.map((d, i) => <Group key={d.day} gap={10} wrap="nowrap"><Text size="sm" w={92}>{DAYS[d.day]}</Text><Switch aria-label={`Open on ${DAYS[d.day]}`} checked={!d.closed} onChange={(e) => day(i, { closed: !e.currentTarget.checked })} />{d.closed ? <Text size="sm" c="gray.6">Closed</Text> : <><TextInput type="time" aria-label="Opens" value={d.open} onChange={(e) => day(i, { open: e.currentTarget.value })} /><Text size="sm">to</Text><TextInput type="time" aria-label="Closes" value={d.close} onChange={(e) => day(i, { close: e.currentTarget.value })} /></>}</Group>)}</Form>;
}
function Printing({ s }) {
  const form = useForm({ receipt: s.receipt, kot: s.kot });
  const stations = useGet('/kots/stations').data || [];
  const jobs = useGet('/print/jobs');
  const [edit, setEdit] = useState(null);
  const [token, setToken] = useState(null);
  const send = useSend({ refresh: ['settings', 'print'], success: 'Printers saved', onSuccess: () => setEdit(null) });
  const run = useSend({ refresh: ['print'], quiet: true });
  const key = useSend({ onSuccess: (d) => setToken(d.token) });
  const store = (list) => send.mutate({ url: '/settings', method: 'put', data: { printers: list.map(({ _id, name, connection, host, port, paperWidth, purpose, stations: st, isActive }) => ({ ...(_id && { _id }), name, connection, host: host || '', port, paperWidth, purpose, stations: st, isActive })) } });
  const test = (p) => run.mutate({ url: `/settings/printers/${p._id}/test` }, { onSuccess: (d) => (d.status === 'failed' ? toastError(d.error || 'The printer did not answer') : toastOk(d.status === 'printed' ? 'Test page printed' : 'Test page sent to the print bridge')), onError: toastError });
  const HOW = { browser: 'Print window of this device', network: 'Network printer', bridge: 'Print bridge' };
  return (
    <Stack>
      <Panel title="Printers" flush action={<Button size="xs" leftSection={<Plus size={14} />} onClick={() => setEdit({ name: '', connection: 'browser', host: '', port: 9100, paperWidth: 80, purpose: 'receipt', stations: [], isActive: true })}>Add printer</Button>}>
        {s.printers.length ? <DataTable rows={s.printers} columns={[{ key: 'name', label: 'Printer', render: (p) => <><b>{p.name}</b><small>{HOW[p.connection]}{p.host ? `, ${p.host}` : ''}</small></> }, { key: 'purpose', label: 'Prints', render: (p) => (p.purpose === 'kot' ? `Kitchen tickets${p.stations.length ? ` for ${p.stations.map((x) => stations.find((y) => y._id === x)?.name).filter(Boolean).join(', ')}` : ''}` : 'Bills') }, { key: 'w', label: 'Paper', hide: true, render: (p) => `${p.paperWidth} mm` }, { key: 'a', label: 'Status', hide: true, render: (p) => <Pill tone={p.isActive ? 'green' : 'gray'}>{p.isActive ? 'On' : 'Off'}</Pill> }, { key: 'x', label: '', render: (p) => <Group gap={6} wrap="nowrap" justify="flex-end">{p.connection !== 'browser' && <Button size="compact-sm" variant="light" loading={run.isPending && run.variables?.url.includes(p._id)} onClick={() => test(p)}>Test</Button>}<Button size="compact-sm" variant="default" onClick={() => setEdit(p)}>Edit</Button></Group> }]} /> : <Text size="sm" p="md" c="gray.6">No printers added. Bills and tickets open in this device&apos;s print window.</Text>}
      </Panel>
      <Form title="Receipts and tickets" form={form}>
        <Textarea label="Top of the receipt" autosize value={form.f.receipt.header || ''} onChange={(e) => form.set('receipt', { header: e.currentTarget.value })} maxLength={300} /><Textarea label="Bottom of the receipt" autosize value={form.f.receipt.footer || ''} onChange={(e) => form.set('receipt', { footer: e.currentTarget.value })} maxLength={300} />
        {form.sw('receipt', 'autoPrint', 'Print the bill as soon as it is paid')}{form.sw('kot', 'autoPrint', 'Print kitchen tickets automatically', 'Needs a network printer or the print bridge')}{form.sw('receipt', 'showLogo', 'Show the logo')}{form.sw('receipt', 'showGstin', 'Show the GSTIN')}{form.sw('receipt', 'showUpiQr', 'Show a UPI QR code on unpaid bills')}
      </Form>
      <Panel title="Print bridge" action={<Button size="xs" variant="light" loading={key.isPending} onClick={() => key.mutate({ url: '/print/bridge/token' })}>Create a new key</Button>}><Text size="sm">Use the bridge when this app runs on the internet and your printers are inside the restaurant. It is a small program that runs on one PC there.</Text><Text size="sm" c="gray.6" mt={4}>{s.bridgeLastSeenAt ? `Last seen ${ago(s.bridgeLastSeenAt)}` : 'It has not connected yet.'}</Text></Panel>
      <Panel title="Recent print jobs" flush><Loaded query={jobs} empty={<Empty title="No print jobs yet" />}>{(rows) => <DataTable rows={rows.slice(0, 15)} columns={[{ key: 'title', label: 'Job', render: (j) => <>{j.title}{j.error && <small className="t-red">{j.error}</small>}</> }, { key: 'at', label: 'When', hide: true, render: (j) => dateTime(j.createdAt) }, { key: 's', label: 'Status', render: (j) => <Pill s={j.status} /> }, { key: 'x', label: '', render: (j) => j.status === 'failed' && <Button size="compact-sm" variant="light" onClick={() => run.mutate({ url: `/print/jobs/${j._id}/retry` }, { onError: toastError })}>Print again</Button> }]} />}</Loaded></Panel>
      <Modal opened={Boolean(edit)} onClose={() => setEdit(null)} title={edit?._id ? 'Edit printer' : 'Add a printer'}>{edit && <form onSubmit={(e) => { e.preventDefault(); store(edit._id ? s.printers.map((p) => (p._id === edit._id ? edit : p)) : [...s.printers, edit]); }}><Stack>
        <TextInput label="Name" placeholder="Counter printer" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.currentTarget.value })} required data-autofocus />
        <Select label="How it is reached" allowDeselect={false} value={edit.connection} onChange={(connection) => setEdit({ ...edit, connection })} data={[{ value: 'browser', label: 'Print window of this device (USB printers)' }, { value: 'network', label: 'Network printer, server on the same network' }, { value: 'bridge', label: 'Network printer, through the print bridge' }]} />
        {edit.connection !== 'browser' && <Group grow><TextInput label="IP address" placeholder="192.168.1.50" value={edit.host} onChange={(e) => setEdit({ ...edit, host: e.currentTarget.value })} required /><NumberInput label="Port" value={edit.port} onChange={(port) => setEdit({ ...edit, port })} /></Group>}
        <Group grow><Select label="Prints" allowDeselect={false} value={edit.purpose} onChange={(purpose) => setEdit({ ...edit, purpose })} data={[{ value: 'receipt', label: 'Bills' }, { value: 'kot', label: 'Kitchen tickets' }]} /><div><Text size="sm" fw={500} mb={3}>Paper</Text><SegmentedControl fullWidth value={String(edit.paperWidth)} onChange={(v) => setEdit({ ...edit, paperWidth: Number(v) })} data={[{ value: '80', label: '80 mm' }, { value: '58', label: '58 mm' }]} /></div></Group>
        {edit.purpose === 'kot' && <MultiSelect label="Stations" placeholder={edit.stations.length ? '' : 'All stations'} value={edit.stations} onChange={(x) => setEdit({ ...edit, stations: x })} data={stations.map((x) => ({ value: x._id, label: x.name }))} />}
        <Switch label="In use" checked={edit.isActive} onChange={(e) => setEdit({ ...edit, isActive: e.currentTarget.checked })} />
        <Group justify="space-between">{edit._id ? <Button variant="subtle" color="red" onClick={() => store(s.printers.filter((p) => p._id !== edit._id))}>Remove</Button> : <span />}<Button type="submit" loading={send.isPending}>Save printer</Button></Group>
      </Stack></form>}</Modal>
      <Modal opened={Boolean(token)} onClose={() => setToken(null)} title="Print bridge key"><Stack><Text size="sm">Copy this key now. It is shown once, and the old key no longer works. The printer guide explains where to paste it.</Text><code className="copy">{token}</code><CopyButton value={token || ''}>{({ copied, copy }) => <Button onClick={copy}>{copied ? 'Copied' : 'Copy key'}</Button>}</CopyButton></Stack></Modal>
    </Stack>
  );
}
function Stations() {
  const q = useGet('/kots/stations');
  const [f, setF] = useState(null);
  const send = useSend({ refresh: ['kots'], success: 'Station saved', onSuccess: () => setF(null) });
  return (
    <Panel title="Kitchen stations" flush action={<Button size="xs" leftSection={<Plus size={14} />} onClick={() => setF({ name: '', code: '', isDefault: false })}>Add station</Button>}>
      <Loaded query={q}>{(rows) => <DataTable rows={rows} onRow={setF} columns={[{ key: 'name', label: 'Station', render: (s) => <b>{s.name}</b> }, { key: 'code', label: 'Code' }, { key: 'd', label: '', render: (s) => s.isDefault && <Pill tone="blue">Default</Pill> }]} />}</Loaded>
      <Modal opened={Boolean(f)} onClose={() => setF(null)} title={f?._id ? 'Edit station' : 'Add a station'} size="sm">{f && <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/kots/stations${f._id ? `/${f._id}` : ''}`, method: f._id ? 'put' : 'post', data: { name: f.name, code: f.code, isDefault: f.isDefault } }); }}><Stack><TextInput label="Name" placeholder="Tandoor" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} required data-autofocus /><TextInput label="Short code" placeholder="TAN" maxLength={8} value={f.code} onChange={(e) => setF({ ...f, code: e.currentTarget.value.toUpperCase() })} required /><Switch label="Default for categories without a station" checked={f.isDefault} onChange={(e) => setF({ ...f, isDefault: e.currentTarget.checked })} /><Group justify="space-between">{f._id && !f.isDefault ? <Button variant="subtle" color="red" onClick={() => send.mutate({ url: `/kots/stations/${f._id}`, method: 'put', data: { isActive: false } })}>Remove</Button> : <span />}<Button type="submit" loading={send.isPending}>Save station</Button></Group></Stack></form>}</Modal>
    </Panel>
  );
}
function BranchForm({ b, onClose }) {
  const form = useForm({ b: { ...omit(b, ['name', 'code', 'phone', 'gstin']), copyMenu: true, isActive: b.isActive !== false }, address: omit(b.address, ADDRESS) });
  const send = useSend({ refresh: ['branches', 'settings'], success: 'Branch saved', onSuccess: onClose });
  const save = (e) => { e.preventDefault(); const { copyMenu, isActive, ...d } = form.f.b; send.mutate({ url: `/branches${b._id ? `/${b._id}` : ''}`, method: b._id ? 'put' : 'post', data: { ...d, address: form.f.address, ...(b._id ? { isActive } : { copyMenu }) } }); };
  return <Modal opened onClose={onClose} title={b._id ? b.name : 'Add a branch'} size="lg"><form onSubmit={save}><Stack><Group grow>{form.tx('b', 'name', 'Name', { required: true })}{form.tx('b', 'code', 'Code', { required: true, maxLength: 8, description: 'Appears in invoice numbers' })}</Group><Group grow>{form.tx('b', 'phone', 'Phone')}{form.tx('b', 'gstin', 'GSTIN', { maxLength: 15 })}</Group><Address form={form} />{b._id ? form.sw('b', 'isActive', 'Open for business') : <Checkbox label="Copy the menu and tax settings from the current branch" checked={form.f.b.copyMenu} onChange={(e) => form.set('b', { copyMenu: e.currentTarget.checked })} />}<Button type="submit" loading={send.isPending}>Save branch</Button></Stack></form></Modal>;
}
function Branches() {
  const q = useGet('/branches');
  const [f, setF] = useState(null);
  return <Panel title="Branches" flush action={<Button size="xs" leftSection={<Plus size={14} />} onClick={() => setF({})}>Add branch</Button>}><Loaded query={q}>{(rows) => <DataTable rows={rows} onRow={setF} columns={[{ key: 'name', label: 'Branch', render: (b) => <><b>{b.name}</b><small>{[b.address?.line1, b.address?.city].filter(Boolean).join(', ')}</small></> }, { key: 'code', label: 'Code' }, { key: 'phone', label: 'Phone', hide: true }, { key: 'a', label: 'Status', render: (b) => <Pill tone={b.isActive ? 'green' : 'gray'}>{b.isActive ? 'Open' : 'Closed'}</Pill> }]} />}</Loaded>{f && <BranchForm b={f} onClose={() => setF(null)} />}</Panel>;
}
function Restaurants() {
  const q = useGet('/restaurants');
  const [f, setF] = useState(null);
  const send = useSend({ refresh: ['restaurants'], success: 'Restaurant created', onSuccess: () => setF(null) });
  const t = (k, l, rest) => <TextInput label={l} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.currentTarget.value })} required {...rest} />;
  return (
    <Panel title="Restaurants" flush action={<Button size="xs" leftSection={<Plus size={14} />} onClick={() => setF({ name: '', branchName: 'Main branch', taxRate: 5, adminName: '', username: '', email: '', password: '' })}>Add restaurant</Button>}>
      <Loaded query={q}>{(rows) => <DataTable rows={rows} columns={[{ key: 'name', label: 'Restaurant', render: (r) => <b>{r.name}</b> }, { key: 'b', label: 'Branches', render: (r) => r.branches.map((b) => b.name).join(', ') }]} />}</Loaded>
      <Modal opened={Boolean(f)} onClose={() => setF(null)} title="Add a restaurant">{f && <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/restaurants', data: { name: f.name, branchName: f.branchName, taxRate: f.taxRate, admin: { name: f.adminName, username: f.username, email: f.email, password: f.password } } }); }}><Stack>{t('name', 'Restaurant name')}<Group grow>{t('branchName', 'First branch')}<NumberInput label="GST rate" suffix="%" min={0} max={100} value={f.taxRate} onChange={(taxRate) => setF({ ...f, taxRate })} required /></Group><Group grow>{t('adminName', 'Owner name')}{t('username', 'Owner username')}</Group>{t('email', 'Owner email', { type: 'email' })}<PasswordInput label="First password" description="The owner must change it at first sign-in" value={f.password} onChange={(e) => setF({ ...f, password: e.currentTarget.value })} required autoComplete="new-password" /><Button type="submit" loading={send.isPending}>Create restaurant</Button></Stack></form>}</Modal>
    </Panel>
  );
}

export default function Settings() {
  const can = useCan();
  const [query, setQuery] = useSearchParams();
  const q = useGet('/settings');
  const parts = [['restaurant', 'Restaurant', Profile], ['tax', 'Taxes and charges', Tax], ['payments', 'Payments and loyalty', Payments], ['service', 'Kitchen and service', Service], ['stations', 'Kitchen stations', Stations], ['printing', 'Printing', Printing], ['hours', 'Opening hours', Hours], can('manage_branches') && ['branches', 'Branches', Branches], can('manage_restaurants') && ['restaurants', 'Restaurants', Restaurants]].filter(Boolean);
  const [id, , Part] = parts.find((p) => p[0] === query.get('section')) || parts[0];
  return (
    <>
      <PageHead title="Settings" />
      <div className="reports">
        <nav className="report-list hide-md" aria-label="Settings sections">{parts.map(([k, l]) => <button key={k} type="button" className="set-link" aria-current={k === id} onClick={() => setQuery({ section: k })}>{l}</button>)}</nav>
        <div><Select className="only-md" mb="md" aria-label="Settings section" allowDeselect={false} value={id} onChange={(section) => setQuery({ section })} data={parts.map(([value, label]) => ({ value, label }))} /><Loaded query={q}>{(s) => <Part key={id} s={s} />}</Loaded></div>
      </div>
    </>
  );
}
