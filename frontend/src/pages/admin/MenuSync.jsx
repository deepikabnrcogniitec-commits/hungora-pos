import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Button, Group, NumberInput, Switch, Text, TextInput } from '@mantine/core';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import { DataTable, Empty, Loaded, PageHead, Panel, VegMark } from '../../components/ui';
import { useGet, useSend } from '../../lib/data';
import { ago, price, symbol } from '../../lib/format';

export default function MenuSync() {
  const { platform } = useParams();
  const config = useGet(`/aggregator/config/${platform}`).data;
  const q = useGet(`/aggregator/menu/${platform}`);
  const [edits, setEdits] = useState({});
  const [raise, setRaise] = useState('');
  const save = useSend({ refresh: ['aggregator'], success: 'Prices saved', onSuccess: () => setEdits({}) });
  const sync = useSend({ refresh: ['aggregator'] });
  const row = (m) => ({ platformPrice: m.platformPrice, isAvailable: m.platformAvailable, platformItemId: m.platformItemId, ...edits[m._id] });
  const set = (m, v) => setEdits({ ...edits, [m._id]: { ...edits[m._id], ...v } });
  const items = q.data || [];
  const store = () => save.mutate({ url: `/aggregator/menu/${platform}/overrides`, method: 'put', data: { overrides: items.map((m) => ({ menuItemId: m._id, ...row(m) })).map((r) => ({ ...r, platformPrice: r.platformPrice === '' ? null : r.platformPrice })) } });
  const dirty = Object.keys(edits).length > 0;
  return (
    <>
      <PageHead title={`${config?.displayName || 'Platform'} menu`} note={config?.lastSyncAt ? `Last sent ${ago(config.lastSyncAt)}` : 'Not sent to the platform yet'}><Button component={Link} to="/admin/aggregators" variant="subtle" leftSection={<ArrowLeft size={16} />}>Integrations</Button><Button variant={dirty ? 'filled' : 'default'} disabled={!dirty} loading={save.isPending} onClick={store}>Save changes</Button><Button leftSection={<RefreshCw size={16} />} disabled={dirty || !config?.isEnabled || !config?.endpoints?.menuSync} loading={sync.isPending} onClick={() => sync.mutate({ url: `/aggregator/menu/${platform}/sync` })}>Send menu</Button></PageHead>
      {config && (!config.isEnabled || !config.endpoints?.menuSync) && <Alert mb="md">You can set prices now. Sending the menu needs the integration switched on, with the platform&apos;s menu path filled in.</Alert>}
      <form className="toolbar" onSubmit={(e) => { e.preventDefault(); setEdits(Object.fromEntries(items.map((m) => [m._id, { ...edits[m._id], platformPrice: Math.round(m.basePrice * (1 + Number(raise) / 100)) }]))); }}><Text size="sm">Set every price to your price plus</Text><NumberInput aria-label="Percent" suffix="%" w={90} min={-50} max={200} value={raise} onChange={setRaise} required /><Button type="submit" variant="light" disabled={raise === ''}>Fill in</Button></form>
      <Panel flush><Loaded query={q} empty={<Empty title="Your menu is empty" />}>{(rows) => <DataTable rows={rows} columns={[{ key: 'n', label: 'Dish', render: (m) => <><VegMark veg={m.isVeg} /> <b>{m.name}</b></> }, { key: 'b', label: 'Your price', num: true, render: (m) => price(m.basePrice) }, { key: 'p', label: 'Platform price', render: (m) => <NumberInput aria-label={`Platform price for ${m.name}`} size="xs" w={110} prefix={symbol()} min={0} placeholder={price(m.basePrice)} value={row(m).platformPrice ?? ''} onChange={(platformPrice) => set(m, { platformPrice })} /> }, { key: 'i', label: 'Platform item ID', hide: true, render: (m) => <TextInput aria-label={`Platform ID for ${m.name}`} size="xs" w={130} value={row(m).platformItemId} onChange={(e) => set(m, { platformItemId: e.currentTarget.value })} /> }, { key: 'a', label: 'Sold there', render: (m) => <Group><Switch aria-label={`Sell ${m.name} on this platform`} color="green" checked={row(m).isAvailable} onChange={(e) => set(m, { isAvailable: e.currentTarget.checked })} /></Group> }]} />}</Loaded></Panel>
    </>
  );
}
