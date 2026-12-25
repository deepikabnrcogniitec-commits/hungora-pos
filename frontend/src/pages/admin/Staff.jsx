import { useState } from 'react';
import { ActionIcon, Alert, Button, Checkbox, CopyButton, Group, Modal, MultiSelect, Select, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react';
import { Confirm, DataTable, Empty, Loaded, PageHead, Pager, Panel, Pill } from '../../components/ui';
import { useGet, useSend } from '../../lib/data';
import { useAuth, useCan } from '../../lib/session';
import { addDays, ago, day, label, ROLE_NAMES, today } from '../../lib/format';

const tempPassword = () => { const a = 'abcdefghjkmnpqrstuvwxyz'; const r = crypto.getRandomValues(new Uint32Array(10)); return Array.from(r, (n, i) => (i > 6 ? n % 10 : a[n % a.length])).join(''); };

function StaffForm({ u, roles, onClose }) {
  const { user } = useAuth();
  const self = u._id === user.id;
  const branches = useGet('/branches').data || [];
  const [f, setF] = useState({ name: u.name || '', username: u.username || '', email: u.email || '', phone: u.phone || '', role: u.role || 'waiter', branches: (u.branches || []).map((b) => b._id || b).concat(u._id ? [] : [user.activeBranch]), department: u.department || '', employeeCode: u.employeeCode || '', joinedOn: u.joinedOn?.slice(0, 10) || '', password: u._id ? '' : tempPassword() });
  const [made, setMade] = useState(null);
  const [ask, setAsk] = useState(false);
  const send = useSend({ refresh: ['users'], success: 'Saved', onSuccess: () => (u._id ? onClose() : setMade({ username: f.username, password: f.password })) });
  const link = useSend({ onSuccess: (d) => setMade({ link: d.link }) });
  const status = useSend({ refresh: ['users'], success: (d) => `${d.name} ${d.isActive ? 'can sign in again' : 'can no longer sign in'}`, onSuccess: onClose });
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.currentTarget.value }) });
  const save = (e) => { e.preventDefault(); const { password, role, branches: b, ...rest } = f; send.mutate({ url: `/users${u._id ? `/${u._id}` : ''}`, method: u._id ? 'put' : 'post', data: { ...rest, joinedOn: f.joinedOn || null, ...(!self && { role, branches: b }), ...(!u._id && { password }) } }); };
  if (made) return <Modal opened onClose={onClose} title={made.link ? 'Password reset link' : 'Account ready'} size="sm"><Stack>
    <Text size="sm">{made.link ? 'Give this link to the person. It works once, for one hour.' : 'Give these details to the person. They choose their own password when they first sign in.'}</Text>
    <Alert color="blue"><Text className="mono" size="sm" style={{ wordBreak: 'break-all' }}>{made.link || <>Username: {made.username}<br />Password: {made.password}</>}</Text></Alert>
    <CopyButton value={made.link || `Username: ${made.username}\nPassword: ${made.password}`}>{({ copied, copy }) => <Button onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>}</CopyButton></Stack></Modal>;
  return (
    <Modal opened onClose={onClose} title={u._id ? u.name : 'Add a staff member'}><form onSubmit={save}><Stack>
      <Group grow><TextInput label="Name" {...bind('name')} required data-autofocus /><TextInput label="Username" {...bind('username')} autoCapitalize="none" required /></Group>
      <Group grow><TextInput label="Email" type="email" {...bind('email')} required /><TextInput label="Phone" {...bind('phone')} /></Group>
      <Select label="Role" allowDeselect={false} disabled={self} value={f.role} onChange={(role) => setF({ ...f, role })} data={roles.filter((r) => r.assignable || r.role === f.role).map((r) => ({ value: r.role, label: ROLE_NAMES[r.role] }))} />
      {branches.length > 1 && <MultiSelect label="Works at" disabled={self} value={f.branches} onChange={(b) => setF({ ...f, branches: b })} data={branches.map((b) => ({ value: b._id, label: b.name }))} />}
      <Group grow><TextInput label="Department" placeholder="Service" {...bind('department')} /><TextInput label="Employee code" {...bind('employeeCode')} /><TextInput label="Joined on" type="date" {...bind('joinedOn')} /></Group>
      {!u._id && <TextInput label="First password" description="They must change it when they first sign in" {...bind('password')} required className="mono" />}
      <Group justify="space-between">{u._id && !self ? <Group gap={4}><Button variant="subtle" color={u.isActive ? 'red' : 'green'} onClick={() => (u.isActive ? setAsk(true) : status.mutate({ url: `/users/${u._id}/status`, method: 'patch', data: { isActive: true } }))}>{u.isActive ? 'Deactivate' : 'Activate'}</Button><Button variant="subtle" onClick={() => link.mutate({ url: `/users/${u._id}/reset-link` })}>Reset password</Button></Group> : <span />}<Button type="submit" loading={send.isPending}>Save</Button></Group>
    </Stack></form>
      <Confirm opened={ask} onClose={() => setAsk(false)} title={`Deactivate ${u.name}?`} action="Deactivate" onConfirm={() => status.mutateAsync({ url: `/users/${u._id}/status`, method: 'patch', data: { isActive: false } }).then(() => true, () => false)}>They are signed out on every device now. Their past orders keep their name.</Confirm>
    </Modal>
  );
}
function People({ roles }) {
  const [f, setF] = useState({ q: '', role: null });
  const [find] = useDebouncedValue(f.q, 300);
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState(null);
  const q = useGet('/users', { page, q: find || undefined, role: f.role || undefined });
  return (
    <>
      <div className="toolbar"><TextInput leftSection={<Search size={16} />} placeholder="Name, username or phone" aria-label="Search staff" value={f.q} onChange={(e) => { setF({ ...f, q: e.currentTarget.value }); setPage(1); }} w={240} /><Select aria-label="Role" clearable placeholder="All roles" value={f.role} onChange={(role) => { setF({ ...f, role }); setPage(1); }} data={roles.map((r) => ({ value: r.role, label: ROLE_NAMES[r.role] }))} /><div className="grow" /><Button leftSection={<Plus size={16} />} onClick={() => setEdit({})}>Add staff</Button></div>
      <Panel flush><Loaded query={q} empty={<Empty title="Nobody matches" />}>{(d) => <><DataTable rows={d.items} onRow={setEdit} columns={[{ key: 'name', label: 'Name', render: (u) => <><b>{u.name}</b><small>{u.username}{u.employeeCode ? `, ${u.employeeCode}` : ''}</small></> }, { key: 'role', label: 'Role', render: (u) => ROLE_NAMES[u.role] }, { key: 'department', label: 'Department', hide: true }, { key: 'b', label: 'Branch', hide: true, render: (u) => u.branches.map((b) => b.name).join(', ') }, { key: 'l', label: 'Last sign-in', hide: true, render: (u) => (u.lastLoginAt ? `${ago(u.lastLoginAt)}` : 'Never') }, { key: 's', label: 'Status', render: (u) => <Pill tone={u.isActive ? 'green' : 'gray'}>{u.isActive ? 'Active' : 'Deactivated'}</Pill> }]} /><Pager data={d} page={page} onPage={setPage} what="staff member" /></>}</Loaded></Panel>
      {edit && <StaffForm key={edit._id || 'new'} u={edit} roles={roles} onClose={() => setEdit(null)} />}
    </>
  );
}
function Roles({ data }) {
  const can = useCan();
  const [role, setRole] = useState('cashier');
  const [edits, setEdits] = useState({});
  const send = useSend({ refresh: ['users'], success: 'Role saved' });
  const r = data.roles.find((x) => x.role === role) || data.roles[0];
  const now = edits[role] || r.permissions;
  const dirty = Boolean(edits[role]);
  return (
    <Panel title="What each role can do" action={r.editable && can('manage_roles') && <Group gap={8}><Button size="xs" variant="subtle" onClick={() => setEdits({ ...edits, [role]: r.defaults })}>Use defaults</Button><Button size="xs" disabled={!dirty} loading={send.isPending} onClick={() => send.mutate({ url: `/users/roles/${role}`, method: 'put', data: { permissions: now.filter((p) => can(p) && p !== 'manage_restaurants') } }, { onSuccess: () => setEdits({}) })}>Save changes</Button></Group>}>
      <Select label="Role" maw={260} allowDeselect={false} value={role} onChange={setRole} data={data.roles.map((x) => ({ value: x.role, label: ROLE_NAMES[x.role] }))} mb="md" />
      {!r.editable && <Text size="sm" c="gray.6" mb="sm">You can see this role but not change it.</Text>}
      <div className="perms">{data.permissions.filter((p) => p !== 'manage_restaurants').map((p) => <Checkbox key={p} label={label(p)} disabled={!r.editable || !can(p)} checked={now.includes(p)} onChange={(e) => setEdits({ ...edits, [role]: e.currentTarget.checked ? [...now, p] : now.filter((x) => x !== p) })} />)}</div>
    </Panel>
  );
}
function Shifts() {
  const [from, setFrom] = useState(() => { const t = today(); return addDays(t, -((new Date(`${t}T00:00:00Z`).getUTCDay() + 6) % 7)); });
  const days = Array.from({ length: 7 }, (_, i) => addDays(from, i));
  const people = useGet('/users', { limit: 200, active: true }).data?.items || [];
  const shifts = useGet('/users/shifts').data || [];
  const q = useGet('/users/shift-assignments', { from, to: days[6] });
  const [pick, setPick] = useState(null);
  const [form, setForm] = useState(null);
  const send = useSend({ refresh: ['users'], onSuccess: () => { setPick(null); setForm(null); } });
  return (
    <Stack>
      <Panel title="Shifts" action={<Button size="xs" variant="light" onClick={() => setForm({ name: '', start: '09:00', end: '17:00' })}>Add shift</Button>}>{shifts.length ? <Group>{shifts.map((s) => <Button key={s._id} variant="default" size="sm" onClick={() => setForm(s)}>{s.name}, {s.start} to {s.end}</Button>)}</Group> : <Text size="sm" c="gray.6">Add shifts such as Morning and Evening to plan the week.</Text>}</Panel>
      {shifts.length > 0 && <Panel flush title="Week plan" action={<Group gap={4}><ActionIcon variant="default" onClick={() => setFrom(addDays(from, -7))} aria-label="Week before"><ChevronLeft size={16} /></ActionIcon><Text size="sm">{day(`${from}T12:00:00Z`)} to {day(`${days[6]}T12:00:00Z`)}</Text><ActionIcon variant="default" onClick={() => setFrom(addDays(from, 7))} aria-label="Next week"><ChevronRight size={16} /></ActionIcon></Group>}>
        <div className="table-wrap"><table className="roster"><thead><tr><th>Staff</th>{days.map((d) => <th key={d}>{day(`${d}T12:00:00Z`)}</th>)}</tr></thead><tbody>{people.map((u) => <tr key={u._id}><th>{u.name}<small>{ROLE_NAMES[u.role]}</small></th>{days.map((d) => { const mine = q.data?.filter((a) => a.user?._id === u._id && a.date === d) || []; return <td key={d}>{mine.map((a) => <span key={a._id} className="shift">{a.shift?.name}<button type="button" onClick={() => send.mutate({ url: `/users/shift-assignments/${a._id}`, method: 'delete' })} aria-label={`Remove ${a.shift?.name} for ${u.name}`}><X size={11} /></button></span>)}<button type="button" className="add" aria-label={`Add a shift for ${u.name} on ${d}`} onClick={() => setPick({ u, d, shift: shifts[0]._id, week: false })}><Plus size={14} /></button></td>; })}</tr>)}</tbody></table></div>
      </Panel>}
      <Modal opened={Boolean(pick)} onClose={() => setPick(null)} title={pick ? `Shift for ${pick.u.name}` : ''} size="sm">{pick && <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/users/shift-assignments', data: { user: pick.u._id, shift: pick.shift, dates: pick.week ? days : [pick.d] } }); }}><Stack><Select label="Shift" allowDeselect={false} value={pick.shift} onChange={(shift) => setPick({ ...pick, shift })} data={shifts.map((s) => ({ value: s._id, label: `${s.name}, ${s.start} to ${s.end}` }))} /><Checkbox label="Every day this week" checked={pick.week} onChange={(e) => setPick({ ...pick, week: e.currentTarget.checked })} /><Button type="submit" loading={send.isPending}>Add shift</Button></Stack></form>}</Modal>
      <Modal opened={Boolean(form)} onClose={() => setForm(null)} title={form?._id ? 'Edit shift' : 'Add a shift'} size="sm">{form && <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/users/shifts${form._id ? `/${form._id}` : ''}`, method: form._id ? 'put' : 'post', data: { name: form.name, start: form.start, end: form.end } }); }}><Stack><TextInput label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.currentTarget.value })} required data-autofocus /><Group grow><TextInput type="time" label="Starts" value={form.start} onChange={(e) => setForm({ ...form, start: e.currentTarget.value })} required /><TextInput type="time" label="Ends" value={form.end} onChange={(e) => setForm({ ...form, end: e.currentTarget.value })} required /></Group><Group justify="space-between">{form._id ? <Button variant="subtle" color="red" onClick={() => send.mutate({ url: `/users/shifts/${form._id}`, method: 'put', data: { isActive: false } })}>Remove</Button> : <span />}<Button type="submit" loading={send.isPending}>Save shift</Button></Group></Stack></form>}</Modal>
    </Stack>
  );
}
export default function Staff() {
  const roles = useGet('/users/roles');
  return (
    <><PageHead title="Staff" /><Loaded query={roles}>{(d) => <Tabs defaultValue="people" keepMounted={false}><Tabs.List mb="md"><Tabs.Tab value="people">People</Tabs.Tab><Tabs.Tab value="shifts">Shifts</Tabs.Tab><Tabs.Tab value="roles">Roles</Tabs.Tab></Tabs.List><Tabs.Panel value="people"><People roles={d.roles} /></Tabs.Panel><Tabs.Panel value="shifts"><Shifts /></Tabs.Panel><Tabs.Panel value="roles"><Roles data={d} /></Tabs.Panel></Tabs>}</Loaded></>
  );
}
