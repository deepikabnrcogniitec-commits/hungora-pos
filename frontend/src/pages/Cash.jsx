import { useState } from 'react';
import { Button, Group, Modal, NumberInput, SegmentedControl, Stack, Text, TextInput } from '@mantine/core';
import { Wallet } from 'lucide-react';
import { DataTable, Empty, Figure, Loaded, PageHead, Pager, Panel, Pill } from '../components/ui';
import { useGet, useSend } from '../lib/data';
import { dateTime, money, symbol, time } from '../lib/format';

const NOTES = [500, 200, 100, 50, 20, 10, 5, 2, 1];

export default function Cash() {
  const now = useGet('/cash/current', undefined, { refetchInterval: 60000 });
  const [page, setPage] = useState(1);
  const past = useGet('/cash', { page, limit: 10 });
  const [ask, setAsk] = useState(null);
  const [f, setF] = useState({ type: 'out', amount: '', reason: '', notes: '' });
  const [count, setCount] = useState({});
  const send = useSend({ refresh: ['cash'], onSuccess: () => { setAsk(null); setCount({}); setF({ type: 'out', amount: '', reason: '', notes: '' }); } });
  const counted = NOTES.reduce((s, n) => s + n * (count[n] || 0), 0);
  const s = now.data;
  return (
    <>
      <PageHead title="Cash drawer" note={s ? `Opened by ${s.openedByName} at ${time(s.createdAt)}` : undefined}>
        {s ? <><Button variant="default" onClick={() => setAsk('entry')}>Cash in or out</Button><Button onClick={() => setAsk('close')}>Count and close</Button></> : now.isSuccess && <Button color="gold.5" c="blue.9" onClick={() => setAsk('open')}>Open the drawer</Button>}
      </PageHead>
      <Loaded query={now}>{(d) => (d ? (
        <>
          <div className="figures"><Figure name="Should be in the drawer" value={money(d.expectedCash)} /><Figure name="Opening float" value={money(d.openingFloat)} /><Figure name="Cash sales" value={money(d.totals.cash)} /><Figure name="Cash refunds" value={money(d.totals.cashRefunds)} /><Figure name="UPI" value={money(d.totals.upi)} /><Figure name="Card" value={money(d.totals.card)} /></div>
          <Panel title="Cash in and out" flush>{d.entries.length ? <DataTable rows={d.entries} rowKey={(r, i) => i} columns={[{ key: 'at', label: 'Time', render: (e) => time(e.at) }, { key: 'reason', label: 'Reason' }, { key: 'byName', label: 'By', hide: true }, { key: 'amount', label: 'Amount', num: true, render: (e) => <span className={e.type === 'out' ? 't-red' : 't-green'}>{e.type === 'out' ? '-' : '+'}{money(e.amount)}</span> }]} /> : <Text p="md" size="sm" c="gray.6">Nothing taken out or added yet.</Text>}</Panel>
        </>
      ) : <Panel><Empty icon={Wallet} title="The drawer is closed" action={<Button onClick={() => setAsk('open')}>Open the drawer</Button>}>Count the starting cash and open the drawer. Every cash payment is then counted for you.</Empty></Panel>)}</Loaded>
      <Panel title="Earlier days" flush className="mt"><Loaded query={past} empty={<Empty title="No closed drawers yet" />}>{(d) => <><DataTable rows={d.items.filter((x) => x.status === 'closed')} columns={[{ key: 'at', label: 'Closed', render: (r) => dateTime(r.closedAt) }, { key: 'closedByName', label: 'By', hide: true }, { key: 'e', label: 'Expected', num: true, render: (r) => money(r.expectedCash) }, { key: 'c', label: 'Counted', num: true, render: (r) => money(r.countedCash) }, { key: 'd', label: 'Difference', num: true, render: (r) => (r.difference ? <Pill tone="red">{r.difference > 0 ? '+' : '-'}{money(Math.abs(r.difference))}</Pill> : <Pill tone="green">Matches</Pill>) }]} /><Pager data={d} page={page} onPage={setPage} what="drawer" /></>}</Loaded></Panel>

      <Modal opened={ask === 'open'} onClose={() => setAsk(null)} title="Open the drawer" size="sm"><form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/cash/open', data: { openingFloat: Number(f.amount) || 0 } }); }}><Stack><NumberInput label="Cash in the drawer now" prefix={symbol()} min={0} decimalScale={2} value={f.amount} onChange={(amount) => setF({ ...f, amount })} size="md" required data-autofocus /><Button type="submit" loading={send.isPending}>Open drawer</Button></Stack></form></Modal>
      <Modal opened={ask === 'entry'} onClose={() => setAsk(null)} title="Cash in or out" size="sm"><form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/cash/entry', data: { type: f.type, amount: Number(f.amount), reason: f.reason } }); }}><Stack><SegmentedControl value={f.type} onChange={(type) => setF({ ...f, type })} data={[{ value: 'out', label: 'Take out' }, { value: 'in', label: 'Add' }]} /><NumberInput label="Amount" prefix={symbol()} min={0.01} decimalScale={2} value={f.amount} onChange={(amount) => setF({ ...f, amount })} required data-autofocus /><TextInput label="Reason" placeholder="Milk, bank deposit" value={f.reason} onChange={(e) => setF({ ...f, reason: e.currentTarget.value })} required /><Button type="submit" loading={send.isPending}>Save</Button></Stack></form></Modal>
      <Modal opened={ask === 'close'} onClose={() => setAsk(null)} title="Count and close"><form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/cash/close', data: { countedCash: counted, notes: f.notes } }); }}>
        <Text size="sm" c="gray.7" mb="sm">Enter how many of each note and coin you have.</Text>
        <div className="count">{NOTES.map((n) => <label key={n}><span>{symbol()}{n}</span><NumberInput min={0} allowDecimal={false} value={count[n] ?? ''} placeholder="0" onChange={(v) => setCount({ ...count, [n]: Number(v) || 0 })} aria-label={`Number of ₹${n}`} /></label>)}</div>
        <dl className="facts" style={{ margin: '14px 0' }}><dt>Counted</dt><dd><b>{money(counted)}</b></dd><dt>Expected</dt><dd>{money(s?.expectedCash)}</dd><dt>Difference</dt><dd className={counted - (s?.expectedCash || 0) ? 't-red' : 't-green'}><b>{money(counted - (s?.expectedCash || 0))}</b></dd></dl>
        <TextInput label="Note" value={f.notes} onChange={(e) => setF({ ...f, notes: e.currentTarget.value })} /><Group justify="flex-end" mt="md"><Button type="submit" loading={send.isPending}>Close the drawer</Button></Group>
      </form></Modal>
    </>
  );
}
