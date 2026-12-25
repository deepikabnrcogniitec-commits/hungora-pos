import { useState } from 'react';
import { Select } from '@mantine/core';
import DateRange from '../../components/DateRange';
import { DataTable, Empty, Loaded, PageHead, Pager, Panel } from '../../components/ui';
import { useGet } from '../../lib/data';
import { dateTime, today } from '../../lib/format';

const KINDS = [['auth', 'Sign-ins and passwords'], ['order', 'Orders and discounts'], ['payment', 'Payments and refunds'], ['cash', 'Cash drawer'], ['stock', 'Stock changes'], ['menu', 'Menu'], ['staff', 'Staff'], ['roles', 'Roles'], ['settings', 'Settings'], ['integration', 'Integrations'], ['report', 'Exports']];
export default function Audit() {
  const [f, setF] = useState(() => ({ from: today(), to: today(), action: null }));
  const [page, setPage] = useState(1);
  const set = (v) => { setF({ ...f, ...v }); setPage(1); };
  const q = useGet('/users/audit', { page, limit: 50, from: f.from, to: f.to, action: f.action || undefined });
  return (
    <><PageHead title="Activity log" note="Entries cannot be edited or deleted."><DateRange value={f} onChange={set} /></PageHead>
      <div className="toolbar"><Select aria-label="Kind" clearable placeholder="All activity" w={220} value={f.action} onChange={(action) => set({ action })} data={KINDS.map(([value, label]) => ({ value, label }))} /></div>
      <Panel flush><Loaded query={q} empty={<Empty title="No activity in this period" />}>{(d) => <><DataTable rows={d.items} columns={[{ key: 'at', label: 'When', render: (a) => dateTime(a.createdAt) }, { key: 'w', label: 'Who', render: (a) => a.userName || 'System' }, { key: 'summary', label: 'What happened', render: (a) => <>{a.summary}{a.meta?.approvedBy && a.meta.approvedBy !== a.userName && <small>Approved by {a.meta.approvedBy}</small>}</> }, { key: 'ip', label: 'Address', hide: true }]} /><Pager data={d} page={page} onPage={setPage} what="entry" /></>}</Loaded></Panel></>
  );
}
