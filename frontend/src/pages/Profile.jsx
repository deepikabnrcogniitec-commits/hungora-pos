import { useState } from 'react';
import { Button, Group, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { Monitor } from 'lucide-react';
import { DataTable, Loaded, PageHead, Pager, Panel, Pill } from '../components/ui';
import PasswordPair from '../components/PasswordPair';
import { useAuth } from '../lib/session';
import { useGet, useSend } from '../lib/data';
import { ago, dateTime, ROLE_NAMES } from '../lib/format';

const device = (ua = '') => `${/Edg/.test(ua) ? 'Edge' : /Chrome/.test(ua) ? 'Chrome' : /Firefox/.test(ua) ? 'Firefox' : /Safari/.test(ua) ? 'Safari' : 'Browser'} on ${/Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Windows/.test(ua) ? 'Windows' : /Mac/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown device'}`;
export default function Profile() {
  const { user, update } = useAuth();
  const [f, setF] = useState({ name: user.name, email: user.email, phone: user.phone || '' });
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState({ a: '', b: '' });
  const [page, setPage] = useState(1);
  const sessions = useGet('/auth/sessions');
  const activity = useGet('/auth/activity', { page, limit: 10 });
  const save = useSend({ success: 'Profile saved', onSuccess: update });
  const change = useSend({ refresh: ['auth'], success: 'Password changed. Other devices were signed out.', onSuccess: () => { setCurrent(''); setPw({ a: '', b: '' }); } });
  const end = useSend({ refresh: ['auth'], success: 'Device signed out' });
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.currentTarget.value }) });
  return (
    <>
      <PageHead title="My profile" note={`${user.username}, ${ROLE_NAMES[user.role]}`} />
      <div className="split cols-2">
        <Panel title="Details"><form onSubmit={(e) => { e.preventDefault(); save.mutate({ url: '/auth/me', method: 'put', data: f }); }}><Stack><TextInput label="Name" {...bind('name')} required /><TextInput label="Email" type="email" {...bind('email')} required /><TextInput label="Phone" {...bind('phone')} /><Group><Button type="submit" loading={save.isPending}>Save details</Button></Group></Stack></form></Panel>
        <Panel title="Password"><form onSubmit={(e) => { e.preventDefault(); change.mutate({ url: '/auth/password', method: 'put', data: { currentPassword: current, newPassword: pw.a } }); }}><Stack><PasswordInput label="Current password" value={current} onChange={(e) => setCurrent(e.currentTarget.value)} autoComplete="current-password" required /><PasswordPair value={pw} onChange={setPw} /><Group><Button type="submit" loading={change.isPending} disabled={!pw.a || pw.a !== pw.b}>Change password</Button></Group></Stack></form></Panel>
        <Panel title="Where you are signed in"><Loaded query={sessions}>{(rows) => <ul className="lines">{rows.map((s) => <li key={s._id}><span><Monitor size={14} style={{ verticalAlign: -2 }} /> {device(s.userAgent)}</span><small>{s.current ? 'This device' : `used ${ago(s.lastUsedAt || s.createdAt)}`}</small>{s.current ? <Pill tone="green">Now</Pill> : <Button size="compact-xs" variant="subtle" color="red" onClick={() => end.mutate({ url: `/auth/sessions/${s._id}`, method: 'delete' })}>Sign out</Button>}</li>)}</ul>}</Loaded></Panel>
        <Panel title="My recent activity" flush><Loaded query={activity} empty={<Text p="md">Nothing yet.</Text>}>{(d) => <><DataTable rows={d.items} columns={[{ key: 'summary', label: 'What' }, { key: 'at', label: 'When', render: (a) => dateTime(a.createdAt) }]} /><Pager data={d} page={page} onPage={setPage} what="entry" /></>}</Loaded></Panel>
      </div>
    </>
  );
}
