import { useState } from 'react';
import { ActionIcon, Alert, Button, Group, NumberInput, Text, TextInput } from '@mantine/core';
import { Banknote, CreditCard, Globe, QrCode, X } from 'lucide-react';
import { toastError, useGet, useSend } from '../lib/data';
import { useSettings } from '../lib/session';
import { newKey } from '../lib/api';
import { METHODS, money, price, symbol } from '../lib/format';

const ICONS = { cash: Banknote, upi: QrCode, card: CreditCard, online: Globe };
const cents = (n) => Math.round((Number(n) || 0) * 100);
/** Notes a guest is likely to hand over for this amount. */
const tenders = (due) => [...new Set([due, ...[50, 100, 500, 1000, 2000].map((n) => Math.ceil(due / n) * n)])].filter((n) => n >= due).slice(0, 5);

export default function PaymentBox({ order, onPaid }) {
  const settings = useSettings();
  const due = (cents(order.total) - cents(order.amountPaid)) / 100;
  const [parts, setParts] = useState([]);
  const left = (cents(due) - parts.reduce((s, p) => s + cents(p.amount), 0)) / 100;
  const [method, setMethod] = useState('cash');
  const [amount, setAmount] = useState('');
  const [received, setReceived] = useState('');
  const [reference, setReference] = useState('');
  // One key per attempt: a double tap or a retry after a lost connection cannot charge twice.
  const [key, setKey] = useState(newKey);
  const send = useSend({ refresh: ['orders', 'tables', 'dashboard', 'cash', 'customers', 'reports'], quiet: true });
  const receipt = useGet(method === 'upi' ? `/orders/${order._id}/receipt` : null);
  const paying = amount === '' ? left : Math.min(Number(amount) || 0, left);
  const change = method === 'cash' && received !== '' ? (cents(received) - cents(paying)) / 100 : 0;
  const now = { method, amount: paying, ...(method === 'cash' && received !== '' ? { received: Number(received) } : {}), ...(reference ? { reference } : {}) };
  const reset = () => { setAmount(''); setReceived(''); setReference(''); };
  const partial = cents(paying) < cents(left);

  const pay = (payments) => send.mutate({ url: `/orders/${order._id}/payment`, data: { idempotencyKey: key, payments } }, {
    onSuccess: (o) => { setKey(newKey()); setParts([]); reset(); onPaid(o); },
    onError: (e) => { if (e.response) setKey(newKey()); toastError(e); },
  });
  const methods = ['cash', 'upi', 'card'].filter((m) => settings?.payments?.[m] !== false);
  if (!due) return <div className="paybox"><Text>Nothing to collect. This bill is fully discounted.</Text><Button size="lg" fullWidth mt="md" color="gold.5" c="blue.9" loading={send.isPending} onClick={() => pay([])}>Close the bill</Button></div>;
  return (
    <form className="paybox" onSubmit={(e) => { e.preventDefault(); if (change >= 0) pay([...parts, now]); }}>
      <div className="pay-due"><span>{parts.length || order.amountPaid > 0 ? 'Left to pay' : 'To pay'}</span><strong>{money(left)}</strong></div>
      {parts.map((p, i) => <div key={i} className="pay-part"><span>{METHODS[p.method]}{p.reference ? ` (${p.reference})` : ''}</span><b>{money(p.amount)}</b><ActionIcon variant="subtle" color="gray" size="sm" onClick={() => setParts(parts.filter((_, j) => j !== i))} aria-label="Remove this part"><X size={14} /></ActionIcon></div>)}
      <div className="pay-methods" role="radiogroup" aria-label="Payment method">{methods.map((m) => { const Icon = ICONS[m]; return <button key={m} type="button" role="radio" aria-checked={method === m} onClick={() => { setMethod(m); setReceived(''); }}><Icon size={20} />{METHODS[m]}</button>; })}</div>
      {method === 'cash' && (
        <>
          <NumberInput label="Cash received" size="md" prefix={symbol()} min={0} decimalScale={2} placeholder={money(paying)} value={received} onChange={setReceived} thousandSeparator="," thousandsGroupStyle="lakh" />
          <Group gap={6} mt={8}>{tenders(paying).map((n) => <Button key={n} size="xs" variant={Number(received) === n ? 'filled' : 'default'} onClick={() => setReceived(n)}>{n === paying ? 'Exact' : price(n)}</Button>)}</Group>
          {received !== '' && <div className={`pay-change ${change < 0 ? 'is-short' : ''}`}><span>{change < 0 ? 'Short by' : 'Change to give'}</span><b>{money(Math.abs(change))}</b></div>}
        </>
      )}
      {method === 'upi' && <>{receipt.data?.upiQr && !partial && !parts.length ? <div className="pay-qr"><img src={receipt.data.upiQr} alt="UPI QR code for this bill" width="170" height="170" /><Text size="sm">Ask the guest to scan this code.</Text></div> : !settings?.payments?.upiId && <Text size="sm" c="gray.6">Add your UPI ID in Settings to show a QR code here.</Text>}<Alert color="gold" my="xs" p="xs">Check that the money has reached your account before you confirm.</Alert></>}
      {method !== 'cash' && <TextInput label={method === 'upi' ? 'UPI reference' : 'Card slip number'} description="Optional, helps when matching payments" value={reference} maxLength={80} onChange={(e) => setReference(e.currentTarget.value)} />}
      <details className="pay-split" open={parts.length > 0 || amount !== ''}><summary>Split the payment</summary>
        <Group align="flex-end" mt={8}><NumberInput label={`Amount by ${METHODS[method]}`} prefix={symbol()} min={0} max={left} decimalScale={2} value={amount} placeholder={String(left)} onChange={setAmount} style={{ flex: 1 }} /><Button variant="light" disabled={!paying || !partial || change < 0} onClick={() => { setParts([...parts, now]); reset(); }}>Add part</Button></Group>
      </details>
      <Button type="submit" size="lg" fullWidth mt="md" color="gold.5" c="blue.9" loading={send.isPending} disabled={!paying || change < 0}>{partial ? `Take part payment ${money(paying)}` : `${method === 'cash' ? 'Take' : 'Confirm'} ${money(due - (partial ? left - paying : 0))}`}</Button>
    </form>
  );
}
