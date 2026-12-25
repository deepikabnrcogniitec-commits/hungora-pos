import { Component, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Group, Loader, Modal, Pagination, Stack, Table, Text, Textarea } from '@mantine/core';
import { CircleAlert, Inbox, Lock } from 'lucide-react';
import { messageOf } from '../lib/api';
import { label, number, plural } from '../lib/format';
import Brand from './Brand';

export function PageHead({ title, note, children }) {
  useEffect(() => { document.title = `${title} | H-smart Serve by Hungora`; }, [title]);
  return (
    <header className="page-head">
      <div>
        <h1>{title}</h1>
        {note && <p>{note}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}
export const Panel = ({ title, action, children, className = '', flush }) => (
  <section className={`panel ${flush ? 'panel-flush' : ''} ${className}`}>
    {(title || action) && <div className="panel-head"><h2>{title}</h2>{action}</div>}
    {children}
  </section>
);
export const Empty = ({ icon: Icon = Inbox, title, children, action }) => (
  <div className="empty"><Icon size={26} strokeWidth={1.6} /><strong>{title}</strong>{children && <p>{children}</p>}{action}</div>
);
export const Splash = () => <div className="splash" role="status" aria-label="Loading"><img src="/hungora-mark.svg" alt="" width="56" /><Loader size="sm" type="dots" /></div>;
export const Denied = () => <Empty icon={Lock} title="Your role does not include this page" action={<Button component={Link} to="/" variant="light">Go to my home page</Button>}>Ask a manager if you need access.</Empty>;

/** Loading, error and empty states for a query, so no page is ever just blank. */
export function Loaded({ query, empty, children }) {
  if (query.isPending) return <div className="loading" role="status" aria-label="Loading"><Loader size="sm" /></div>;
  if (query.isError && !query.data) return <Empty icon={CircleAlert} title="This could not be loaded" action={<Button variant="light" onClick={() => query.refetch()}>Try again</Button>}>{messageOf(query.error)}</Empty>;
  const list = Array.isArray(query.data) ? query.data : query.data?.items;
  if (empty && list && !list.length) return empty;
  return children(query.data);
}

const TONES = {
  pending: 'blue', new: 'blue', accepted: 'blue', ordered: 'blue', booked: 'blue', sent: 'blue', queued: 'gray', draft: 'gray', held: 'gray', unsent: 'gray', closed: 'gray',
  preparing: 'gold', partial: 'gold', cleaning: 'gold', awaiting_transfer: 'gold', partially_refunded: 'gold', reserved: 'blue', occupied: 'gold', seated: 'gold', low: 'gold',
  ready: 'green', served: 'green', completed: 'green', paid: 'green', received: 'green', success: 'green', printed: 'green', available: 'green', connected: 'green', open: 'green', active: 'green',
  cancelled: 'red', failed: 'red', refunded: 'red', rejected: 'red', error: 'red', out: 'red', no_show: 'red', late: 'red',
};
const WORDS = { pending: 'In kitchen', partial: 'Part paid', unsent: 'Not sent', partially_refunded: 'Part refunded', awaiting_transfer: 'To be sent', no_show: 'No show' };
export const Pill = ({ s, children, tone }) => <span className={`pill pill-${tone || TONES[s] || 'gray'}`}><i />{children || WORDS[s] || label(s)}</span>;
export const PayPill = ({ s }) => <Pill s={s} tone={s === 'pending' ? 'gray' : undefined}>{s === 'pending' ? 'Unpaid' : undefined}</Pill>;
export const VegMark = ({ veg, egg }) => (veg === undefined || veg === null ? null : <span className={`veg ${veg ? 'is-veg' : egg ? 'is-egg' : 'is-non'}`} title={veg ? 'Vegetarian' : egg ? 'Contains egg' : 'Non-vegetarian'} role="img" aria-label={veg ? 'Vegetarian' : egg ? 'Contains egg' : 'Non-vegetarian'} />);

/** columns: [{ key, label, render?, num?, hide? }]. `hide` drops a column on phones. */
export function DataTable({ columns, rows, onRow, rowKey = (r, i) => r._id || i, foot, caption }) {
  return (
    <div className="table-wrap">
      <Table highlightOnHover={Boolean(onRow)} className="data-table">
        {caption && <caption className="sr-only">{caption}</caption>}
        <Table.Thead><Table.Tr>{columns.map((c) => <Table.Th key={c.key} className={`${c.num ? 'num' : ''} ${c.hide ? 'hide-sm' : ''}`}>{c.label}</Table.Th>)}</Table.Tr></Table.Thead>
        <Table.Tbody>
          {rows.map((r, i) => (
            <Table.Tr key={rowKey(r, i)} className={onRow ? 'clickable' : ''} onClick={onRow ? () => onRow(r) : undefined} tabIndex={onRow ? 0 : undefined} onKeyDown={onRow ? (e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onRow(r); } : undefined}>
              {columns.map((c) => <Table.Td key={c.key} className={`${c.num ? 'num' : ''} ${c.hide ? 'hide-sm' : ''}`}>{c.render ? c.render(r) : r[c.key]}</Table.Td>)}
            </Table.Tr>
          ))}
        </Table.Tbody>
        {foot && <Table.Tfoot><Table.Tr>{columns.map((c, i) => <Table.Td key={c.key} className={`${c.num ? 'num' : ''} ${c.hide ? 'hide-sm' : ''}`}>{foot[c.key] ?? (i === 0 ? 'Total' : '')}</Table.Td>)}</Table.Tr></Table.Tfoot>}
      </Table>
    </div>
  );
}
export const Pager = ({ data, page, onPage, what = 'record' }) => (data ? (
  <Group justify="space-between" className="pager">
    <Text size="sm" c="gray.6">{plural(data.total ?? data.count ?? 0, what)}</Text>
    {data.pages > 1 && <Pagination size="sm" total={data.pages} value={page} onChange={onPage} siblings={1} getControlProps={(c) => ({ 'aria-label': `${label(c)} page` })} />}
  </Group>
) : null);

/** One dialog for "are you sure" and "say why". Pass `reason` to require a written reason. */
export function Confirm({ opened, onClose, title, children, action = 'Confirm', danger = true, reason, onConfirm }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { if ((await onConfirm(text.trim())) !== false) { setText(''); onClose(); } } finally { setBusy(false); }
  };
  return (
    <Modal opened={opened} onClose={onClose} title={title} size="sm">
      <form onSubmit={go}>
        <Stack>
          {children && <Text size="sm" c="gray.7" component="div">{children}</Text>}
          {reason && <Textarea label={reason === true ? 'Reason' : reason} value={text} onChange={(e) => setText(e.currentTarget.value)} required autosize minRows={2} maxLength={200} data-autofocus />}
          <Group justify="flex-end">
            <Button variant="default" onClick={onClose}>Go back</Button>
            <Button type="submit" color={danger ? 'red' : 'blue'} loading={busy} data-autofocus={!reason || undefined}>{action}</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export const Figure = ({ name, value, note, tone, to }) => {
  const body = <><span>{name}</span><strong className={tone ? `t-${tone}` : ''}>{typeof value === 'number' ? number(value) : value}</strong>{note && <small>{note}</small>}</>;
  return to ? <Link className="figure" to={to}>{body}</Link> : <div className="figure">{body}</div>;
};

export class Boundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return <Empty icon={CircleAlert} title="This page stopped working" action={<Button onClick={() => window.location.reload()}>Reload</Button>}>Your saved orders are safe on the server.</Empty>;
  }
}
/** Sign-in and setup: one page, the brand above a single panel. */
export function AuthFrame({ title, note, top, wide, children }) {
  useEffect(() => { document.title = `${title} | H-smart Serve by Hungora`; }, [title]);
  return (
    <main className="auth">
      <Brand size={52} />
      <div className={`auth-panel ${wide ? 'wide' : ''}`}>{top}<h1>{title}</h1>{note && <p className="auth-note">{note}</p>}{children}</div>
    </main>
  );
}
