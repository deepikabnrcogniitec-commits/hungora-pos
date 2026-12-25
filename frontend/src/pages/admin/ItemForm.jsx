import { useState } from 'react';
import { ActionIcon, Button, Checkbox, Chip, FileButton, Group, MultiSelect, NumberInput, Select, SegmentedControl, Stack, Switch, Text, Textarea, TextInput } from '@mantine/core';
import { X } from 'lucide-react';
import { Confirm } from '../../components/ui';
import { useGet, useSend } from '../../lib/data';
import { useSettings } from '../../lib/session';
import { fileUrl } from '../../lib/api';
import { money, number, symbol } from '../../lib/format';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function ItemForm({ item, cats, onClose }) {
  const settings = useSettings();
  const stations = useGet('/kots/stations').data || [];
  const groups = useGet('/menu/modifier-groups').data || [];
  const menu = useGet('/menu').data || [];
  const [id, setId] = useState(item._id);
  const [image, setImage] = useState(item.image);
  const [remove, setRemove] = useState(false);
  const [f, setF] = useState({
    name: item.name || '', category: item.category || cats[0]?.key || null, price: item.price ?? '', shortCode: item.shortCode || '', diet: item.isVeg === false ? (item.containsEgg ? 'egg' : 'non') : 'veg', description: item.description || '', preparationTime: item.preparationTime ?? 15, hsn: item.hsn || '',
    variants: (item.variants || []).map(({ _id, name, price, isAvailable }) => ({ _id, name, price, isAvailable })), modifierGroups: item.modifierGroups || [], taxRule: item.taxRule || null, station: item.station || null, isCombo: Boolean(item.isCombo), comboItems: item.comboItems || [], happyHour: { enabled: false, percentOff: 0, days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '19:00', ...item.happyHour },
  });
  const set = (k) => (e) => setF({ ...f, [k]: e?.currentTarget ? e.currentTarget.value : e });
  const list = (k, i, v) => setF({ ...f, [k]: v ? f[k].map((x, j) => (j === i ? { ...x, ...v } : x)) : f[k].filter((_, j) => j !== i) });
  const send = useSend({ refresh: ['menu'], success: 'Dish saved' });
  const upload = useSend({ refresh: ['menu'], success: 'Photo saved', onSuccess: (d) => setImage(d.image) });
  const save = (e) => {
    e.preventDefault();
    const { diet, ...rest } = f;
    const data = { ...rest, isVeg: diet === 'veg', containsEgg: diet === 'egg', price: Number(f.variants.length ? Math.max(...f.variants.map((v) => v.price)) : f.price) || 0, preparationTime: Number(f.preparationTime) || 0, comboItems: f.isCombo ? f.comboItems : [], happyHour: { ...f.happyHour, percentOff: Number(f.happyHour.percentOff) || 0 } };
    send.mutate({ url: `/menu${id ? `/${id}` : ''}`, method: id ? 'put' : 'post', data }, { onSuccess: (d) => { if (id) onClose(); else { setId(d._id); setF({ ...f, variants: d.variants.map(({ _id, name, price, isAvailable }) => ({ _id, name, price, isAvailable })) }); } } });
  };
  const singles = menu.filter((m) => !m.isCombo && m._id !== id);
  return (
    <form onSubmit={save}><Stack>
      <TextInput label="Name" value={f.name} onChange={set('name')} required data-autofocus />
      <Group grow align="flex-start"><Select label="Category" allowDeselect={false} value={f.category} onChange={set('category')} data={cats.map((c) => ({ value: c.key, label: c.name }))} required />{!f.variants.length && <NumberInput label="Price" prefix={symbol()} min={0} decimalScale={2} value={f.price} onChange={set('price')} required />}<TextInput label="Short code" placeholder="For quick search" maxLength={12} value={f.shortCode} onChange={set('shortCode')} /></Group>
      <SegmentedControl value={f.diet} onChange={set('diet')} data={[{ value: 'veg', label: 'Vegetarian' }, { value: 'egg', label: 'Contains egg' }, { value: 'non', label: 'Non-vegetarian' }]} />
      <div><Group justify="space-between" mb={6}><Text size="sm" fw={500}>Sizes</Text><Button size="compact-xs" variant="light" onClick={() => setF({ ...f, variants: [...f.variants, { name: '', price: Number(f.price) || 0, isAvailable: true }] })}>Add size</Button></Group>
        {f.variants.map((v, i) => <Group key={v._id || i} wrap="nowrap" gap={8} mb={6}><TextInput aria-label="Size name" placeholder="Half" value={v.name} onChange={(e) => list('variants', i, { name: e.currentTarget.value })} required style={{ flex: 1 }} /><NumberInput aria-label="Size price" prefix={symbol()} min={0} decimalScale={2} w={110} value={v.price} onChange={(p) => list('variants', i, { price: Number(p) || 0 })} /><Switch aria-label="Available" checked={v.isAvailable} onChange={(e) => list('variants', i, { isAvailable: e.currentTarget.checked })} /><ActionIcon variant="subtle" color="red" onClick={() => list('variants', i, null)} aria-label="Remove size"><X size={16} /></ActionIcon></Group>)}{!f.variants.length && <Text size="xs" c="gray.6">Add sizes such as Half and Full if this dish has them.</Text>}</div>
      <MultiSelect label="Add-ons and choices" placeholder={f.modifierGroups.length ? '' : 'None'} value={f.modifierGroups} onChange={set('modifierGroups')} data={groups.map((g) => ({ value: g._id, label: g.name }))} />
      <Checkbox label="This is a combo of other dishes" checked={f.isCombo} onChange={(e) => setF({ ...f, isCombo: e.currentTarget.checked })} />
      {f.isCombo && <div>{f.comboItems.map((c, i) => { const m = singles.find((x) => x._id === c.menuItem); return <Group key={i} wrap="nowrap" gap={8} mb={6}><Select aria-label="Dish" searchable value={c.menuItem} onChange={(menuItem) => list('comboItems', i, { menuItem, variantId: singles.find((x) => x._id === menuItem)?.variants[0]?._id || null })} data={singles.map((x) => ({ value: x._id, label: x.name }))} style={{ flex: 1 }} required />{m?.variants.length > 0 && <Select aria-label="Size" w={100} allowDeselect={false} value={c.variantId} onChange={(variantId) => list('comboItems', i, { variantId })} data={m.variants.map((v) => ({ value: v._id, label: v.name }))} />}<NumberInput aria-label="Quantity" w={64} min={1} max={50} value={c.quantity} onChange={(q) => list('comboItems', i, { quantity: Number(q) || 1 })} /><ActionIcon variant="subtle" color="red" onClick={() => list('comboItems', i, null)} aria-label="Remove dish"><X size={16} /></ActionIcon></Group>; })}<Button size="compact-xs" variant="light" onClick={() => setF({ ...f, comboItems: [...f.comboItems, { menuItem: null, variantId: null, quantity: 1 }] })}>Add dish to combo</Button></div>}
      <Textarea label="Description" autosize value={f.description} onChange={set('description')} maxLength={500} />
      <Group grow><Select label="GST" clearable placeholder={`Default (${settings?.tax?.rules.find((r) => r.isDefault)?.name || 'none'})`} value={f.taxRule} onChange={set('taxRule')} data={(settings?.tax?.rules || []).map((r) => ({ value: r._id, label: r.name }))} /><Select label="Cooked at" clearable placeholder="Category's station" value={f.station} onChange={set('station')} data={stations.map((s) => ({ value: s._id, label: s.name }))} /></Group>
      <Group grow><NumberInput label="Cooking time" suffix=" min" min={0} max={600} value={f.preparationTime} onChange={set('preparationTime')} /><TextInput label="HSN / SAC code" value={f.hsn} maxLength={10} onChange={set('hsn')} /></Group>
      <Switch label="Happy hour price" checked={f.happyHour.enabled} onChange={(e) => setF({ ...f, happyHour: { ...f.happyHour, enabled: e.currentTarget.checked } })} />
      {f.happyHour.enabled && <Stack gap="xs"><Group grow><NumberInput label="Percent off" suffix="%" min={0} max={100} value={f.happyHour.percentOff} onChange={(v) => setF({ ...f, happyHour: { ...f.happyHour, percentOff: v } })} /><TextInput type="time" label="From" value={f.happyHour.start} onChange={(e) => setF({ ...f, happyHour: { ...f.happyHour, start: e.currentTarget.value } })} /><TextInput type="time" label="To" value={f.happyHour.end} onChange={(e) => setF({ ...f, happyHour: { ...f.happyHour, end: e.currentTarget.value } })} /></Group><Chip.Group multiple value={f.happyHour.days.map(String)} onChange={(d) => setF({ ...f, happyHour: { ...f.happyHour, days: d.map(Number) } })}><Group gap={6}>{DAYS.map((d, i) => <Chip key={d} size="xs" value={String(i)}>{d}</Chip>)}</Group></Chip.Group></Stack>}
      <Group justify="space-between">{id ? <Button variant="subtle" color="red" onClick={() => setRemove(true)}>Remove from menu</Button> : <span />}<Button type="submit" loading={send.isPending}>{id ? 'Save dish' : 'Save and continue'}</Button></Group>
      {id && <div className="panel"><Group justify="space-between"><Text fw={600} size="sm">Photo</Text><FileButton accept="image/png,image/jpeg,image/webp" onChange={(file) => { if (file) { const d = new FormData(); d.append('file', file); upload.mutate({ url: `/menu/${id}/image`, data: d }); } }}>{(p) => <Button {...p} size="xs" variant="light" loading={upload.isPending}>{image ? 'Change photo' : 'Add photo'}</Button>}</FileButton></Group>{image && <img src={fileUrl(image)} alt={f.name} className="photo" />}</div>}
    </Stack>
      {id && !f.isCombo && <RecipeForm id={id} variants={f.variants.filter((v) => v._id)} price={Number(f.price) || 0} />}
      <Confirm opened={remove} onClose={() => setRemove(false)} title={`Remove ${f.name}?`} action="Remove dish" onConfirm={() => send.mutateAsync({ url: `/menu/${id}`, method: 'delete' }).then(() => { onClose(); return true; }, () => false)}>It leaves the till at once. Past bills keep it, and you can put it back later.</Confirm>
    </form>
  );
}

/** Ingredients used by one portion. Stock goes down by this much each time the dish goes to the kitchen. */
function RecipeForm({ id, variants, price }) {
  const stock = useGet('/inventory').data || [];
  const saved = useGet('/menu/recipes', { menuItem: id });
  const [variant, setVariant] = useState(variants[0]?._id || null);
  const [edits, setEdits] = useState({});
  const send = useSend({ refresh: ['menu'], success: 'Recipe saved', onSuccess: () => setEdits({}) });
  const key = variant || 'all';
  const rows = edits[key] || saved.data?.find((r) => String(r.variantId || '') === String(variant || ''))?.ingredients.map((i) => ({ inventory: i.inventory?._id, quantity: i.quantity })) || [];
  const set = (next) => setEdits({ ...edits, [key]: next });
  const cost = rows.reduce((s, r) => s + (stock.find((x) => x._id === r.inventory)?.price || 0) * (Number(r.quantity) || 0), 0);
  const sells = variants.find((v) => v._id === variant)?.price || price;
  return (
    <div className="panel mt">
      <Group justify="space-between" mb="xs"><div><Text fw={600} size="sm">Recipe</Text><Text size="xs" c="gray.6">What one portion uses. Stock goes down automatically.</Text></div>{variants.length > 1 && <SegmentedControl size="xs" value={variant} onChange={setVariant} data={variants.map((v) => ({ value: v._id, label: v.name }))} />}</Group>
      {rows.map((r, i) => <Group key={i} wrap="nowrap" gap={8} mb={6}><Select aria-label="Ingredient" searchable value={r.inventory} onChange={(v) => set(rows.map((x, j) => (j === i ? { ...x, inventory: v } : x)))} data={stock.map((s) => ({ value: s._id, label: s.name, disabled: rows.some((x) => x.inventory === s._id) && s._id !== r.inventory }))} style={{ flex: 1 }} /><NumberInput aria-label="Quantity used" w={130} min={0} decimalScale={4} suffix={` ${stock.find((s) => s._id === r.inventory)?.unit || ''}`} value={r.quantity} onChange={(v) => set(rows.map((x, j) => (j === i ? { ...x, quantity: v } : x)))} /><ActionIcon variant="subtle" color="red" aria-label="Remove ingredient" onClick={() => set(rows.filter((_, j) => j !== i))}><X size={16} /></ActionIcon></Group>)}
      <Group justify="space-between" mt="xs"><Button size="xs" variant="light" onClick={() => set([...rows, { inventory: null, quantity: '' }])}>Add ingredient</Button>{cost > 0 && <Text size="sm">Costs {money(cost)}{sells ? `, ${number(Math.round((cost / sells) * 100))}% of the price` : ''}</Text>}<Button size="xs" disabled={!edits[key] || rows.some((r) => !r.inventory || !Number(r.quantity))} loading={send.isPending} onClick={() => send.mutate({ url: '/menu/recipes', method: 'put', data: { menuItem: id, variantId: variant, ingredients: rows.map((r) => ({ inventory: r.inventory, quantity: Number(r.quantity) })) } })}>Save recipe</Button></Group>
    </div>
  );
}
