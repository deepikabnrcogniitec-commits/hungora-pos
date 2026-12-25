import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Accordion, Alert, Button, CopyButton, Drawer, Group, Modal, NumberInput, PasswordInput, Stack, Switch, Text, TextInput } from '@mantine/core';
import { CircleCheck, Plug, Plus } from 'lucide-react';
import { DataTable, Empty, Loaded, PageHead, Pager, Panel, Pill } from '../../components/ui';
import { toastError, toastOk, useGet, useSend } from '../../lib/data';
import { ago, dateTime, label, money, PLATFORMS } from '../../lib/format';

const PATHS = [['health', 'Connection check'], ['accept', 'Accept order'], ['reject', 'Reject order'], ['ready', 'Food ready'], ['pickedUp', 'Picked up'], ['menuSync', 'Send menu'], ['availability', 'Item availability']];
const EVENTS = { order: 'Order received', accept: 'Order accepted', reject: 'Order rejected', ready: 'Food ready', pickedUp: 'Picked up', menuSync: 'Menu sent', availability: 'Availability sent', health: 'Connection check' };

function Status({ c }) {
  if (c.connectionStatus === 'connected') return <Pill s="connected">Connected</Pill>;
  if (c.connectionStatus === 'error') return <Pill s="error">Connection failed</Pill>;
  return <Pill tone="gray">{c.hasWebhookSecret || c.apiKey ? 'Not tested' : 'Not set up'}</Pill>;
}
function Setup({ c, onClose }) {
  const [f, setF] = useState({ displayName: c.displayName, storeId: c.storeId || '', platformBaseUrl: c.platformBaseUrl || '', apiKey: '', apiSecret: '', webhookSecret: '', signatureHeader: c.signatureHeader || '', autoAccept: c.autoAccept, defaultPrepTime: c.defaultPrepTime, isEnabled: c.isEnabled, endpoints: Object.fromEntries(PATHS.map(([k]) => [k, c.endpoints?.[k] || ''])) });
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.currentTarget.value }) });
  const send = useSend({ refresh: ['aggregator'], success: 'Integration saved', onSuccess: onClose });
  const link = c.webhookPath && `${window.location.origin}${c.webhookPath}`;
  return (
    <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/aggregator/config/${c.platform}`, method: 'put', data: { ...f, defaultPrepTime: Number(f.defaultPrepTime) || 20 } }); }}><Stack>
      <Alert color="blue">These details come from the platform after it approves you as a partner. Leave a secret empty to keep the one already saved.</Alert>
      <Group grow><TextInput label="Name" {...bind('displayName')} required /><TextInput label="Store ID" {...bind('storeId')} /></Group>
      <PasswordInput label="Webhook secret" description={c.hasWebhookSecret ? 'Saved' : 'Needed before you switch this on, so fake orders are refused'} {...bind('webhookSecret')} autoComplete="new-password" />
      <Group grow><PasswordInput label="API key" description={c.apiKey ? `Saved, ends ${c.apiKey.slice(-4)}` : 'Not saved yet'} {...bind('apiKey')} autoComplete="new-password" /><PasswordInput label="API secret" description={c.hasApiSecret ? 'Saved' : 'Not saved yet'} {...bind('apiSecret')} autoComplete="new-password" /></Group>
      <TextInput label="API address" type="url" placeholder="https://" {...bind('platformBaseUrl')} />
      {link ? <div><Text size="sm" fw={500}>Webhook address to give the platform</Text><Group gap={8} wrap="nowrap" mt={4}><code className="copy">{link}</code><CopyButton value={link}>{({ copied, copy }) => <Button size="xs" variant="light" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>}</CopyButton></Group></div> : <Text size="sm" c="gray.6">Save once to get the webhook address for the platform.</Text>}
      <Accordion variant="contained"><Accordion.Item value="paths"><Accordion.Control>API paths</Accordion.Control><Accordion.Panel><Text size="xs" c="gray.6" mb="xs">Copy these from the platform&apos;s partner documents. An empty path means that update is not sent.</Text><Stack gap="xs">{PATHS.map(([k, l]) => <TextInput key={k} label={l} placeholder="/path" value={f.endpoints[k]} onChange={(e) => setF({ ...f, endpoints: { ...f.endpoints, [k]: e.currentTarget.value } })} />)}<TextInput label="Signature header" {...bind('signatureHeader')} /></Stack></Accordion.Panel></Accordion.Item></Accordion>
      <Group grow align="flex-end"><NumberInput label="Usual cooking time" suffix=" min" min={1} max={180} value={f.defaultPrepTime} onChange={(defaultPrepTime) => setF({ ...f, defaultPrepTime })} /><Switch mb={8} label="Accept orders automatically" checked={f.autoAccept} onChange={(e) => setF({ ...f, autoAccept: e.currentTarget.checked })} /></Group>
      <Switch label="Switched on" checked={f.isEnabled} onChange={(e) => setF({ ...f, isEnabled: e.currentTarget.checked })} />
      <Button type="submit" loading={send.isPending}>Save integration</Button>
    </Stack></form>
  );
}
export default function Integrations() {
  const [open, setOpen] = useState(null);
  const [name, setName] = useState(null);
  const [page, setPage] = useState(1);
  const q = useGet('/aggregator/config');
  const logs = useGet('/aggregator/logs', { page, limit: 20 });
  const stats = useGet('/aggregator/analytics').data || [];
  const test = useSend({ refresh: ['aggregator'], quiet: true });
  const retry = useSend({ refresh: ['aggregator'] });
  const check = (c) => test.mutate({ url: `/aggregator/config/${c.platform}/test` }, { onSuccess: (d) => (d.connected ? toastOk(d.message) : toastError(d.message)), onError: toastError });
  const add = (e) => { e.preventDefault(); const platform = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^[^a-z]+|_+$/g, ''); if (platform.length < 2) return toastError('Use at least two letters'); setOpen({ platform, displayName: name.trim(), signatureHeader: 'x-webhook-signature', defaultPrepTime: 20, autoAccept: false, isEnabled: false, endpoints: {} }); return setName(null); };
  return (
    <>
      <PageHead title="Integrations" note="A platform shows as connected only after a real test call succeeds."><Button variant="default" leftSection={<Plus size={16} />} onClick={() => setName('')}>Add another platform</Button></PageHead>
      <Loaded query={q}>{(rows) => <Panel flush><ul className="platforms">{rows.map((c) => { const s = stats.find((x) => x.platform === c.platform); return (
        <li key={c.platform}>
          <span className={`p-mark ${c.connectionStatus === 'connected' ? 'is-on' : ''}`}>{c.connectionStatus === 'connected' ? <CircleCheck size={20} /> : <Plug size={20} />}</span>
          <div><strong>{c.displayName}</strong><small>{c.connectionMessage || (c.isEnabled ? 'Receiving orders' : 'Add the partner details from the platform to begin')}</small><small>{[c.lastVerifiedAt && `Tested ${ago(c.lastVerifiedAt)}`, c.lastWebhookAt && `last order ${ago(c.lastWebhookAt)}`, c.lastSyncAt && `menu sent ${ago(c.lastSyncAt)}`, s && `${s.totalOrders} orders, ${money(s.totalRevenue)}`].filter(Boolean).join(', ')}</small></div>
          <Group gap={6}><Status c={c} />{c.isEnabled && <Pill tone="blue">Switched on</Pill>}</Group>
          <Group gap={6}>{c._id && <><Button size="xs" variant="light" loading={test.isPending && test.variables?.url.includes(`/${c.platform}/`)} onClick={() => check(c)}>Test</Button><Button size="xs" variant="default" component={Link} to={`/admin/menu-sync/${c.platform}`}>Menu</Button></>}<Button size="xs" onClick={() => setOpen(c)}>{c._id ? 'Edit' : 'Set up'}</Button></Group>
        </li>
      ); })}</ul></Panel>}</Loaded>
      <Panel title="Messages sent and received" flush className="mt"><Loaded query={logs} empty={<Empty icon={Plug} title="No messages yet">Every order and update between you and a platform is listed here.</Empty>}>{(d) => <><DataTable rows={d.items} columns={[{ key: 'at', label: 'When', render: (l) => dateTime(l.createdAt) }, { key: 'p', label: 'Platform', render: (l) => PLATFORMS[l.platform] || label(l.platform) }, { key: 'e', label: 'Message', render: (l) => <>{EVENTS[l.event] || label(l.event)}<small>{[l.platformOrderId, l.error].filter(Boolean).join(': ')}</small></> }, { key: 'status', label: 'Result', render: (l) => <Pill s={l.status} tone={l.status === 'pending' ? 'gold' : undefined}>{l.status === 'pending' ? 'Waiting' : undefined}</Pill> }, { key: 'x', label: '', render: (l) => l.direction === 'out' && l.status === 'failed' && <Button size="compact-sm" variant="light" onClick={() => retry.mutate({ url: `/aggregator/logs/${l._id}/retry` })}>Send again</Button> }]} /><Pager data={d} page={page} onPage={setPage} what="message" /></>}</Loaded></Panel>
      <Drawer opened={Boolean(open)} onClose={() => setOpen(null)} position="right" size={520} title={open?.displayName}>{open && <Setup c={open} onClose={() => setOpen(null)} />}</Drawer>
      <Modal opened={name !== null} onClose={() => setName(null)} title="Add a platform" size="sm"><form onSubmit={add}><Stack><TextInput label="Platform name" value={name || ''} onChange={(e) => setName(e.currentTarget.value)} required data-autofocus /><Button type="submit">Continue</Button></Stack></form></Modal>
    </>
  );
}
