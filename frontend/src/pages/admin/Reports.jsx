import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Group, NavLink, SegmentedControl, Select } from '@mantine/core';
import { Download } from 'lucide-react';
import DateRange from '../../components/DateRange';
import { Columns } from '../../components/Charts';
import { DataTable, Empty, Loaded, PageHead, Pager, Panel, Pill } from '../../components/ui';
import { toastError, useGet } from '../../lib/data';
import { useCan } from '../../lib/session';
import { download } from '../../lib/api';
import { date, dateTime, label, money, number, ORDER_TYPES, plural, today } from '../../lib/format';

const GROUPS = [['Sales', ['sales', 'orders', 'payments', 'gst', 'discounts', 'refunds']], ['Menu', ['items', 'categories', 'slow_items']], ['Operations', ['staff', 'tables', 'platforms']], ['Stock', ['inventory', 'wastage', 'purchases']]];
const show = (v, c, group) => {
  if (v === null || v === undefined || v === '') return '';
  if (c.type === 'money') return money(v);
  if (c.type === 'number') return number(v);
  if (c.type === 'datetime') return <span className="nowrap">{dateTime(v)}</span>;
  if (c.key === 'status' || c.key === 'paymentStatus') return <Pill s={v} />;
  if (c.key === 'period' && group === 'day') return <span className="nowrap">{date(`${v}T06:00:00Z`)}</span>;
  return c.type === 'label' ? ORDER_TYPES[v] || label(v) : v;
};
export default function Reports() {
  const can = useCan();
  const go = useNavigate();
  const [query, setQuery] = useSearchParams();
  const name = query.get('report') || 'sales';
  const range = { from: query.get('from') || today(), to: query.get('to') || query.get('from') || today() };
  const [group, setGroup] = useState('day');
  const [type, setType] = useState(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(null);
  const set = (v) => { setPage(1); setQuery({ report: name, ...range, ...v }); };
  const list = useGet('/reports').data || [];
  const title = list.find((r) => r.id === name)?.title;
  const typed = ['sales', 'orders', 'gst', 'items', 'categories', 'discounts'].includes(name);
  const params = { ...range, page, limit: 50, ...(name === 'sales' && { group }), ...(typed && type && { type }) };
  const q = useGet(`/reports/${name}`, params, { placeholderData: undefined });
  const save = async (format) => { setBusy(format); await download(`/reports/${name}/export/${format}`, { ...params, page: undefined, limit: undefined }).catch(toastError); setBusy(null); };
  return (
    <>
      <PageHead title="Reports"><DateRange value={range} onChange={set} /></PageHead>
      <div className="reports">
        <nav className="report-list hide-md" aria-label="Reports">{GROUPS.map(([g, ids]) => <div key={g}><span>{g}</span>{ids.map((id) => <NavLink key={id} component="button" type="button" active={id === name} label={list.find((r) => r.id === id)?.title || label(id)} onClick={() => set({ report: id })} />)}</div>)}</nav>
        <div>
          <div className="toolbar">
            <Select className="only-md" aria-label="Report" allowDeselect={false} value={name} onChange={(report) => set({ report })} data={list.map((r) => ({ value: r.id, label: r.title }))} />
            {name === 'sales' && <SegmentedControl value={group} onChange={setGroup} data={[{ value: 'day', label: 'Daily' }, { value: 'week', label: 'Weekly' }, { value: 'month', label: 'Monthly' }]} />}
            {typed && <Select aria-label="Order type" placeholder="All order types" clearable w={160} value={type} onChange={(v) => { setType(v); setPage(1); }} data={Object.entries(ORDER_TYPES).map(([value, l]) => ({ value, label: l }))} />}
            <div className="grow" />{can('export_reports') && <Group gap={6}>{[['csv', 'CSV'], ['xlsx', 'Excel'], ['pdf', 'PDF']].map(([f, l]) => <Button key={f} variant="default" size="sm" leftSection={<Download size={15} />} loading={busy === f} onClick={() => save(f)}>{l}</Button>)}</Group>}
          </div>
          <Panel flush title={title}><Loaded query={q}>{(d) => (d.rows.length ? <>
            {name === 'sales' && d.rows.length > 1 && <div className="report-chart"><Columns title="Sales" every={Math.ceil(d.rows.length / 12)} rows={d.rows.map((r) => ({ key: r.period, label: group === 'day' ? date(`${r.period}T06:00:00Z`) : r.period, short: group === 'day' ? date(`${r.period}T06:00:00Z`).slice(0, 6) : r.period.slice(group === 'month' ? 2 : 5), value: r.total, note: plural(r.orders, 'bill') }))} /></div>}
            <DataTable rows={d.rows} rowKey={(r, i) => `${r._id || ''}${i}`} onRow={d.link ? (r) => go(`/orders/${r._id}`) : undefined} columns={d.columns.map((c) => ({ key: c.key, label: c.label, num: ['money', 'number'].includes(c.type), render: (r) => show(r[c.key], c, group) }))} foot={Object.keys(d.totals || {}).length ? Object.fromEntries(d.columns.filter((c) => d.totals[c.key] !== undefined).map((c) => [c.key, show(d.totals[c.key], c)])) : undefined} />
            {d.pages > 1 && <Pager data={d} page={page} onPage={setPage} what="row" />}{d.note && <p className="report-note">{d.note}</p>}
          </> : <Empty title="Nothing in this period">Choose other dates to see figures.</Empty>)}</Loaded></Panel>
        </div>
      </div>
    </>
  );
}
