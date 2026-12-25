import { useRef, useState } from 'react';
import { Alert, Button, Checkbox, Drawer, FileButton, Group, Modal, NumberInput, SegmentedControl, Select, Stack, Switch, Table, Tabs, Text, TextInput } from '@mantine/core';
import { Download, Plus, Search, Upload, UtensilsCrossed } from 'lucide-react';
import { DataTable, Empty, Loaded, PageHead, Panel, Pill, VegMark } from '../../components/ui';
import ItemForm from './ItemForm';
import { toastError, useGet, useSend } from '../../lib/data';
import { useCan } from '../../lib/session';
import { download, fileUrl } from '../../lib/api';
import { date, money, plural, price, symbol, ymd } from '../../lib/format';

function Items({ cats }) {
  const [f, setF] = useState({ q: '', category: null, archived: false });
  const [edit, setEdit] = useState(null);
  const [bulk, setBulk] = useState(false);
  const q = useGet('/menu', f.archived ? { archived: true } : undefined);
  const send = useSend({ refresh: ['menu'] });
  const name = (k) => cats.find((c) => c.key === k)?.name || k;
  const text = f.q.toLowerCase();
  return (
    <>
      <div className="toolbar">
        <TextInput leftSection={<Search size={16} />} placeholder="Dish or code" aria-label="Search dishes" value={f.q} onChange={(e) => setF({ ...f, q: e.currentTarget.value })} />
        <Select aria-label="Category" placeholder="All categories" clearable value={f.category} onChange={(category) => setF({ ...f, category })} data={cats.map((c) => ({ value: c.key, label: c.name }))} />
        <Checkbox label="Removed dishes" checked={f.archived} onChange={(e) => setF({ ...f, archived: e.currentTarget.checked })} />
        <div className="grow" /><Button variant="default" leftSection={<Upload size={16} />} onClick={() => setBulk(true)}>Upload list</Button><Button leftSection={<Plus size={16} />} onClick={() => setEdit({})}>Add dish</Button>
      </div>
      <Panel flush><Loaded query={q} empty={<Empty icon={UtensilsCrossed} title={f.archived ? 'No removed dishes' : 'Your menu is empty'}>{f.archived ? '' : 'Add dishes one by one, or upload a spreadsheet.'}</Empty>}>{(items) => (
        <DataTable rows={items.filter((m) => (!f.category || m.category === f.category) && (!text || m.name.toLowerCase().includes(text) || m.shortCode?.toLowerCase().includes(text)))} columns={[
          { key: 'name', label: 'Dish', render: (m) => <button type="button" className="dish-cell" onClick={() => setEdit(m)}>{m.image && <img src={fileUrl(m.image)} alt="" width="38" height="38" />}<span><VegMark veg={m.isVeg} egg={m.containsEgg} /> <b>{m.name}</b><small>{[m.shortCode && `Code ${m.shortCode}`, m.isCombo && 'Combo', m.variants.length > 0 && plural(m.variants.length, 'size'), m.happyHour?.enabled && `${m.happyHour.percentOff}% happy hour`].filter(Boolean).join(', ')}</small></span></button> },
          { key: 'category', label: 'Category', hide: true, render: (m) => name(m.category) }, { key: 'tax', label: 'GST', num: true, hide: true, render: (m) => `${m.taxRate}%` }, { key: 'price', label: 'Price', num: true, render: (m) => (m.variants.length ? m.variants.map((v) => price(v.price)).join(' / ') : price(m.price)) },
          { key: 'on', label: f.archived ? '' : 'Available', render: (m) => (f.archived ? <Button size="xs" variant="light" onClick={() => send.mutate({ url: `/menu/${m._id}/restore` })}>Put back</Button> : <Switch color="green" aria-label={`${m.name} available`} checked={m.available} onChange={(e) => send.mutate({ url: `/menu/${m._id}/availability`, method: 'patch', data: { available: e.currentTarget.checked } })} />) },
        ]} />
      )}</Loaded></Panel>
      <Drawer opened={Boolean(edit)} onClose={() => setEdit(null)} position="right" size={620} title={edit?._id ? edit.name : 'Add a dish'}>{edit && <ItemForm key={edit._id || 'new'} item={edit} cats={cats} onClose={() => setEdit(null)} />}</Drawer>
      {bulk && <Bulk onClose={() => setBulk(false)} />}
    </>
  );
}
function Bulk({ onClose }) {
  const [file, setFile] = useState(null);
  const [check, setCheck] = useState(null);
  const reset = useRef(null);
  const send = useSend({ refresh: ['menu'] });
  const up = (f, dryRun) => { const data = new FormData(); data.append('file', f); return send.mutateAsync({ url: '/menu/bulk', data, params: { dryRun } }).then(setCheck, () => setFile(null)); };
  return (
    <Modal opened onClose={onClose} title="Upload a menu list" size="lg"><Stack>
      <Text size="sm">Use a CSV or Excel file with the columns name, category and price. A dish with the same name is updated, not repeated. Nothing is saved until you confirm.</Text>
      <Group><Button variant="default" leftSection={<Download size={16} />} onClick={() => download('/menu/bulk/template').catch(toastError)}>Get the template</Button><FileButton resetRef={reset} accept=".csv,.xlsx" onChange={(f) => { if (f) { setFile(f); setCheck(null); up(f, true); } }}>{(p) => <Button {...p} loading={send.isPending && !check}>{file ? 'Choose another file' : 'Choose file'}</Button>}</FileButton></Group>
      {check && <Alert color={check.dryRun ? 'blue' : 'green'} title={check.dryRun ? 'Ready to save' : 'Menu saved'}>{plural(check.created, 'new dish', 'new dishes')}, {plural(check.updated, 'update')}{check.categoriesAdded ? `, ${plural(check.categoriesAdded, 'new category')}` : ''}{check.errors.length ? `. ${plural(check.errors.length, 'row')} will be skipped:` : '.'}</Alert>}
      {check?.errors.length > 0 && <div className="scroll-240"><Table><Table.Tbody>{check.errors.map((e) => <Table.Tr key={e.line}><Table.Td>Row {e.line}</Table.Td><Table.Td>{e.name}</Table.Td><Table.Td className="t-red">{e.problem}</Table.Td></Table.Tr>)}</Table.Tbody></Table></div>}
      {check?.dryRun && <Button disabled={!(check.created + check.updated)} loading={send.isPending} onClick={() => up(file, false)}>Save {plural(check.created + check.updated, 'dish', 'dishes')}</Button>}
      {check && !check.dryRun && <Button onClick={onClose}>Done</Button>}
    </Stack></Modal>
  );
}

function Categories({ cats }) {
  const stations = useGet('/kots/stations').data || [];
  const [f, setF] = useState(null);
  const send = useSend({ refresh: ['menu'], onSuccess: () => setF(null) });
  return (
    <>
      <div className="toolbar"><Text size="sm" c="gray.7">A category decides where its dishes are cooked and the order they appear on the till.</Text><div className="grow" /><Button leftSection={<Plus size={16} />} onClick={() => setF({ name: '', station: null, sort: cats.length })}>Add category</Button></div>
      <Panel flush><DataTable rows={cats} onRow={setF} columns={[{ key: 'name', label: 'Category', render: (c) => <b>{c.name}</b> }, { key: 'station', label: 'Kitchen station', render: (c) => stations.find((s) => s._id === c.station)?.name || 'Default station' }, { key: 'sort', label: 'Position', num: true, render: (c) => (c.sort ?? 0) + 1 }, { key: 'a', label: 'On the till', render: (c) => <Pill tone={c.isActive === false ? 'gray' : 'green'}>{c.isActive === false ? 'Hidden' : 'Shown'}</Pill> }]} /></Panel>
      <Modal opened={Boolean(f)} onClose={() => setF(null)} title={f?._id ? 'Edit category' : 'Add a category'} size="sm">{f && <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/menu/categories${f._id ? `/${f._id}` : ''}`, method: f._id ? 'put' : 'post', data: { name: f.name, station: f.station || null, sort: f.sort, isActive: f.isActive !== false } }); }}><Stack>
        <TextInput label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} required data-autofocus /><Select label="Cooked at" clearable placeholder="Default station" value={f.station || null} onChange={(station) => setF({ ...f, station })} data={stations.map((s) => ({ value: s._id, label: s.name }))} /><NumberInput label="Position" min={1} value={(f.sort ?? 0) + 1} onChange={(v) => setF({ ...f, sort: (Number(v) || 1) - 1 })} /><Switch label="Show on the till" checked={f.isActive !== false} onChange={(e) => setF({ ...f, isActive: e.currentTarget.checked })} />
        <Group justify="space-between">{f._id ? <Button variant="subtle" color="red" onClick={() => send.mutate({ url: `/menu/categories/${f._id}`, method: 'delete' })}>Delete</Button> : <span />}<Button type="submit" loading={send.isPending}>Save</Button></Group>
      </Stack></form>}</Modal>
    </>
  );
}

function Choices() {
  const q = useGet('/menu/modifier-groups');
  const [f, setF] = useState(null);
  const send = useSend({ refresh: ['menu'], onSuccess: () => setF(null) });
  const opt = (i, v) => setF({ ...f, options: v ? f.options.map((o, j) => (j === i ? { ...o, ...v } : o)) : f.options.filter((_, j) => j !== i) });
  return (
    <>
      <div className="toolbar"><Text size="sm" c="gray.7">Add-ons with a price and choices such as spice level. Link them to dishes in the dish form.</Text><div className="grow" /><Button leftSection={<Plus size={16} />} onClick={() => setF({ name: '', kind: 'addon', minSelect: 0, maxSelect: 0, options: [{ name: '', price: 0, isAvailable: true }] })}>Add group</Button></div>
      <Panel flush><Loaded query={q} empty={<Empty title="No add-ons or choices yet" />}>{(rows) => <DataTable rows={rows} onRow={setF} columns={[{ key: 'name', label: 'Group', render: (g) => <><b>{g.name}</b><small>{g.kind === 'addon' ? 'Paid add-ons' : 'Free choices'}</small></> }, { key: 'o', label: 'Options', render: (g) => g.options.map((o) => `${o.name}${o.price ? ` ${price(o.price)}` : ''}`).join(', ') }, { key: 'r', label: 'Guests pick', hide: true, render: (g) => (g.minSelect ? `At least ${g.minSelect}` : g.maxSelect ? `Up to ${g.maxSelect}` : 'Any number') }]} />}</Loaded></Panel>
      <Modal opened={Boolean(f)} onClose={() => setF(null)} title={f?._id ? 'Edit group' : 'Add a group'} size="lg">{f && <form onSubmit={(e) => { e.preventDefault(); const { name, kind, minSelect, maxSelect, options } = f; send.mutate({ url: `/menu/modifier-groups${f._id ? `/${f._id}` : ''}`, method: f._id ? 'put' : 'post', data: { name, kind, minSelect, maxSelect, options } }); }}><Stack>
        <TextInput label="Group name" value={f.name} onChange={(e) => setF({ ...f, name: e.currentTarget.value })} required data-autofocus /><SegmentedControl value={f.kind} onChange={(kind) => setF({ ...f, kind })} data={[{ value: 'addon', label: 'Paid add-ons' }, { value: 'modifier', label: 'Free choices' }]} />
        <Group grow><NumberInput label="Must pick at least" min={0} max={30} value={f.minSelect} onChange={(v) => setF({ ...f, minSelect: Number(v) || 0 })} /><NumberInput label="Can pick at most" description="0 means no limit" min={0} max={30} value={f.maxSelect} onChange={(v) => setF({ ...f, maxSelect: Number(v) || 0 })} /></Group>
        {f.options.map((o, i) => <Group key={o._id || i} wrap="nowrap" gap={8}><TextInput aria-label={`Option ${i + 1}`} placeholder="Option" value={o.name} onChange={(e) => opt(i, { name: e.currentTarget.value })} required style={{ flex: 1 }} /><NumberInput aria-label="Price" prefix={symbol()} min={0} decimalScale={2} w={100} value={o.price} onChange={(v) => opt(i, { price: Number(v) || 0 })} /><Switch aria-label="Available" checked={o.isAvailable} onChange={(e) => opt(i, { isAvailable: e.currentTarget.checked })} /><Button variant="subtle" color="red" size="xs" px={6} disabled={f.options.length === 1} onClick={() => opt(i, null)}>Remove</Button></Group>)}
        <Group justify="space-between"><Button variant="light" size="xs" onClick={() => setF({ ...f, options: [...f.options, { name: '', price: 0, isAvailable: true }] })}>Add option</Button><Group>{f._id && <Button variant="subtle" color="red" onClick={() => send.mutate({ url: `/menu/modifier-groups/${f._id}`, method: 'delete' })}>Delete group</Button>}<Button type="submit" loading={send.isPending}>Save</Button></Group></Group>
      </Stack></form>}</Modal>
    </>
  );
}

function Coupons() {
  const q = useGet('/menu/coupons');
  const [f, setF] = useState(null);
  const send = useSend({ refresh: ['menu'], onSuccess: () => setF(null) });
  const n = (k) => ({ value: f[k], onChange: (v) => setF({ ...f, [k]: v }) });
  const save = (e) => { e.preventDefault(); send.mutate({ url: `/menu/coupons${f._id ? `/${f._id}` : ''}`, method: f._id ? 'put' : 'post', data: { code: f.code, description: f.description || '', type: f.type, value: Number(f.value), minOrder: Number(f.minOrder) || 0, maxDiscount: Number(f.maxDiscount) || 0, usageLimit: Number(f.usageLimit) || 0, validFrom: f.validFrom || null, validTo: f.validTo || null, isActive: f.isActive } }); };
  return (
    <>
      <div className="toolbar"><div className="grow" /><Button leftSection={<Plus size={16} />} onClick={() => setF({ code: '', type: 'percent', value: '', minOrder: '', maxDiscount: '', usageLimit: '', isActive: true })}>Add coupon</Button></div>
      <Panel flush><Loaded query={q} empty={<Empty title="No coupons yet" />}>{(rows) => <DataTable rows={rows} onRow={(c) => setF({ ...c, validFrom: c.validFrom ? ymd(c.validFrom) : '', validTo: c.validTo ? ymd(c.validTo) : '' })} columns={[{ key: 'code', label: 'Code', render: (c) => <><b className="mono">{c.code}</b><small>{c.description}</small></> }, { key: 'v', label: 'Saves', render: (c) => `${c.type === 'percent' ? `${c.value}%` : money(c.value)}${c.maxDiscount ? ` up to ${price(c.maxDiscount)}` : ''}` }, { key: 'm', label: 'Smallest bill', hide: true, render: (c) => (c.minOrder ? price(c.minOrder) : 'Any') }, { key: 'u', label: 'Used', num: true, render: (c) => `${c.usedCount}${c.usageLimit ? ` of ${c.usageLimit}` : ''}` }, { key: 't', label: 'Until', hide: true, render: (c) => (c.validTo ? date(c.validTo) : 'No end date') }, { key: 's', label: 'Status', render: (c) => <Pill tone={c.isActive && !(c.validTo && new Date(c.validTo) < new Date()) ? 'green' : 'gray'}>{!c.isActive ? 'Off' : c.validTo && new Date(c.validTo) < new Date() ? 'Ended' : 'Active'}</Pill> }]} />}</Loaded></Panel>
      <Modal opened={Boolean(f)} onClose={() => setF(null)} title={f?._id ? `Coupon ${f.code}` : 'Add a coupon'}>{f && <form onSubmit={save}><Stack>
        <Group grow><TextInput label="Code" value={f.code} onChange={(e) => setF({ ...f, code: e.currentTarget.value.toUpperCase() })} required data-autofocus /><SegmentedControl mt={24} value={f.type} onChange={(type) => setF({ ...f, type })} data={[{ value: 'percent', label: 'Percent' }, { value: 'flat', label: 'Rupees' }]} /></Group>
        <Group grow><NumberInput label={f.type === 'percent' ? 'Percent off' : 'Amount off'} min={0} decimalScale={2} {...n('value')} required /><NumberInput label="Most it can save" placeholder="No limit" prefix={symbol()} min={0} {...n('maxDiscount')} /></Group>
        <Group grow><NumberInput label="Smallest bill" placeholder="Any" prefix={symbol()} min={0} {...n('minOrder')} /><NumberInput label="Total uses" placeholder="No limit" min={0} {...n('usageLimit')} /></Group>
        <Group grow><TextInput type="date" label="Starts" value={f.validFrom || ''} onChange={(e) => setF({ ...f, validFrom: e.currentTarget.value })} /><TextInput type="date" label="Ends" value={f.validTo || ''} onChange={(e) => setF({ ...f, validTo: e.currentTarget.value })} /></Group>
        <TextInput label="Note for staff" value={f.description || ''} onChange={(e) => setF({ ...f, description: e.currentTarget.value })} /><Switch label="Active" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.currentTarget.checked })} /><Button type="submit" loading={send.isPending}>Save coupon</Button>
      </Stack></form>}</Modal>
    </>
  );
}

export default function Menu() {
  const can = useCan();
  const cats = useGet('/menu/categories');
  return (
    <><PageHead title="Menu" /><Tabs defaultValue="items" keepMounted={false}><Tabs.List mb="md"><Tabs.Tab value="items">Dishes</Tabs.Tab><Tabs.Tab value="cats">Categories</Tabs.Tab><Tabs.Tab value="mods">Add-ons and choices</Tabs.Tab>{can('manage_coupons') && <Tabs.Tab value="coupons">Coupons</Tabs.Tab>}</Tabs.List>
      <Tabs.Panel value="items"><Items cats={cats.data || []} /></Tabs.Panel><Tabs.Panel value="cats"><Categories cats={cats.data || []} /></Tabs.Panel><Tabs.Panel value="mods"><Choices /></Tabs.Panel><Tabs.Panel value="coupons"><Coupons /></Tabs.Panel></Tabs></>
  );
}
