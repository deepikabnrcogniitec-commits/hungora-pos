import { useLayoutEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Alert, Button, Checkbox, Drawer, Group, Modal, NumberInput, SegmentedControl, Select, Stack, Tabs, Text, TextInput } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { LayoutGrid, Pencil, Plus } from 'lucide-react';
import { Confirm, Empty, Loaded, PageHead, Pill } from '../components/ui';
import { useGet, useSend } from '../lib/data';
import { useCan } from '../lib/session';
import { useNow } from '../lib/hooks';
import { elapsed, minutesSince, money, plural, time } from '../lib/format';

const SIZE = { square: [2, 2], round: [2, 2], rect: [3, 2] };
const chairs = (t) => { const [w] = SIZE[t.shape || 'square']; const n = Math.min(t.capacity, 12); const top = Math.min(Math.ceil(n / 2), w * 2); return [top, Math.min(n - top, w * 2)]; };
const stateOf = (t) => (t.orders.some((o) => o.status === 'ready') ? 'ready' : t.orders.some((o) => o.billPrints > 0 && o.paymentStatus !== 'paid') ? 'billed' : t.status);
const STATE = { available: 'Free', occupied: 'Occupied', ready: 'Food ready', billed: 'Bill given', reserved: 'Reserved', cleaning: 'Cleaning' };

function TableShape({ t, now, U, onClick, edit, onMove }) {
  const [w, h] = SIZE[t.shape || 'square'];
  const [drag, setDrag] = useState(null);
  const start = useRef(null);
  const [top, bottom] = chairs(t);
  const x = drag ? drag.x : t.x || 0;
  const y = drag ? drag.y : t.y || 0;
  const s = stateOf(t);
  const down = (e) => { if (!edit) return; e.currentTarget.setPointerCapture(e.pointerId); start.current = { px: e.clientX, py: e.clientY, x: t.x || 0, y: t.y || 0 }; };
  const move = (e) => { if (!start.current) return; const p = start.current; setDrag({ x: Math.max(0, Math.round(p.x + (e.clientX - p.px) / U)), y: Math.max(0, Math.round(p.y + (e.clientY - p.py) / U)) }); };
  const up = () => { if (drag && (drag.x !== t.x || drag.y !== t.y)) onMove(t, drag); else if (edit && start.current) onClick(t); start.current = null; setDrag(null); };
  const nudge = (e) => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (edit && d) { e.preventDefault(); onMove(t, { x: Math.max(0, (t.x || 0) + d[0]), y: Math.max(0, (t.y || 0) + d[1]) }); } };
  return (
    <button type="button" className={`tbl tbl-${t.shape || 'square'} is-${s} ${edit ? 'is-edit' : ''}`} style={{ left: x * U + 14, top: y * U + 14, width: w * U, height: h * U }}
      onClick={edit ? undefined : () => onClick(t)} onPointerDown={down} onPointerMove={move} onPointerUp={up} onKeyDown={nudge}
      aria-label={`Table ${t.number}, ${t.capacity} seats, ${STATE[s]}${t.orders.length ? `, ${money(t.openTotal)}` : ''}`}>
      <span className="ch ch-top" aria-hidden="true">{Array.from({ length: top }, (_, i) => <i key={i} />)}</span><span className="ch ch-bot" aria-hidden="true">{Array.from({ length: bottom }, (_, i) => <i key={i} />)}</span>
      <strong>{t.number}</strong>
      {t.orders.length > 0 ? <><small>{elapsed(t.orders[0].createdAt, now)}</small><b>{t.openTotal ? money(t.openTotal).replace('.00', '') : 'Paid'}</b></> : t.mergedInto ? <small>Joined</small> : t.nextReservation ? <small>{time(t.nextReservation.startAt)}</small> : t.status !== 'available' ? <small>{STATE[t.status]}</small> : <small>{t.capacity} seats</small>}
    </button>
  );
}

/** One floor-plan step grows from 42 to 66 pixels, so the room fills wide screens. */
function Plan({ tables, now, edit, onPick, onMove }) {
  const box = useRef(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => { setWidth(box.current.clientWidth); const o = new ResizeObserver(([e]) => setWidth(e.contentRect.width)); o.observe(box.current); return () => o.disconnect(); }, []);
  const wide = Math.max(...tables.map((t) => (t.x || 0) + SIZE[t.shape || 'square'][0]), 12);
  const deep = Math.max(...tables.map((t) => (t.y || 0) + 2), 8);
  const U = Math.round(Math.min(66, Math.max(42, (width - 60) / wide)));
  return <div ref={box} className={`floor ${edit ? 'is-edit' : ''}`} style={{ '--u': `${U}px` }}><div style={{ width: wide * U + 40, height: deep * U + 40, position: 'relative' }}>{tables.map((t) => <TableShape key={t._id} t={t} now={now} U={U} edit={edit} onClick={onPick} onMove={onMove} />)}</div></div>;
}

function TablePanel({ t, tables, onClose, onEdit }) {
  const go = useNavigate();
  const can = useCan();
  const [join, setJoin] = useState(null);
  const send = useSend({ refresh: ['tables'] });
  const status = (s) => send.mutate({ url: `/tables/${t._id}/status`, method: 'patch', data: { status: s } }, { onSuccess: onClose });
  const main = t.mergedInto && tables.find((x) => x._id === t.mergedInto);
  if (main) return <Alert>This table is joined to table {main.number}. It becomes free when that table is billed.{can('manage_tables') && <Button mt="sm" size="xs" variant="light" onClick={() => send.mutate({ url: `/tables/${main._id}/separate` }, { onSuccess: onClose })}>Separate the tables</Button>}</Alert>;
  return (
    <Stack>
      <Group justify="space-between"><Text>{plural(t.capacity, 'seat')}{t.section ? `, section ${t.section}` : ''}{t.joined.length ? `, joined with ${t.joined.join(', ')}` : ''}</Text><Pill s={t.status}>{STATE[t.status]}</Pill></Group>
      {t.nextReservation && <Alert color="blue" title={`Reserved for ${t.nextReservation.name} at ${time(t.nextReservation.startAt)}`}>{plural(t.nextReservation.partySize, 'guest')}{t.nextReservation.phone ? `, ${t.nextReservation.phone}` : ''}{can('manage_tables') && <Button mt="xs" size="xs" onClick={() => send.mutate({ url: `/tables/reservations/${t.nextReservation._id}`, method: 'put', data: { status: 'seated' } }, { onSuccess: () => go(`/pos?table=${t._id}`) })}>Guests have arrived</Button>}</Alert>}
      {t.status === 'reserved' && t.reservationName && <Text size="sm">Held for {t.reservationName}{t.reservationTime ? `, ${t.reservationTime}` : ''}</Text>}
      {t.orders.map((o) => (
        <div key={o._id} className="mini-bill">
          <Link to={`/orders/${o._id}`}><strong>#{o.orderNumber}</strong> <Pill s={o.status} /></Link><b>{money(o.total - o.amountPaid)}</b>
          <small>{elapsed(o.createdAt)}{o.guests ? `, ${plural(o.guests, 'guest')}` : ''}{o.waiterName ? `, ${o.waiterName}` : ''}</small>
          <Group gap={6}>{can('edit_order') && <Button size="xs" variant="light" onClick={() => go(`/pos?order=${o._id}`)}>Add items</Button>}{can('process_payment') && <Button size="xs" onClick={() => go(`/billing/${o._id}`)}>Bill</Button>}</Group>
        </div>
      ))}
      {can('create_order') && t.status !== 'cleaning' && <Button size="md" color={t.orders.length ? 'blue' : 'gold.5'} c={t.orders.length ? undefined : 'blue.9'} variant={t.orders.length ? 'default' : 'filled'} onClick={() => go(`/pos?table=${t._id}`)}>{t.orders.length ? 'Start a separate bill' : 'Take an order'}</Button>}
      {can('manage_tables') && (
        <Group gap={8}>
          {t.status === 'cleaning' && <Button color="green" onClick={() => status('available')}>Table is clean</Button>}
          {t.status === 'available' && <><Button variant="default" size="xs" onClick={() => status('reserved')}>Hold this table</Button><Button variant="default" size="xs" onClick={() => status('cleaning')}>Needs cleaning</Button></>}
          {t.status === 'reserved' && <Button variant="default" size="xs" onClick={() => status('available')}>Release table</Button>}
          {t.joined.length > 0 ? <Button variant="default" size="xs" onClick={() => send.mutate({ url: `/tables/${t._id}/separate` })}>Separate tables</Button> : <Button variant="default" size="xs" onClick={() => setJoin([])}>Join tables</Button>}
        </Group>
      )}
      {can('manage_floors') && <Button variant="subtle" size="xs" leftSection={<Pencil size={14} />} onClick={() => onEdit(t)}>Edit table</Button>}
      {join && <div className="mini-bill"><Text fw={600} size="sm">Join free tables to table {t.number}</Text><Checkbox.Group value={join} onChange={setJoin}><Group my="xs">{tables.filter((x) => x.status === 'available' && x._id !== t._id && !x.joined.length).map((x) => <Checkbox key={x._id} value={x._id} label={x.number} />)}</Group></Checkbox.Group><Button size="xs" disabled={!join.length} onClick={() => send.mutate({ url: `/tables/${t._id}/join`, data: { tableIds: join } }, { onSuccess: onClose })}>Join</Button></div>}
    </Stack>
  );
}

function TableForm({ t, floors, next, onClose }) {
  const [f, setF] = useState({ number: t.number || next, capacity: t.capacity || 4, shape: t.shape || 'square', floor: t.floor || floors[0]?._id, section: t.section || '' });
  const [remove, setRemove] = useState(false);
  const send = useSend({ refresh: ['tables'], onSuccess: onClose });
  return (
    <Modal opened onClose={onClose} title={t._id ? `Table ${t.number}` : 'Add a table'} size="sm">
      <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/tables${t._id ? `/${t._id}` : ''}`, method: t._id ? 'put' : 'post', data: f }); }}>
        <Stack>
          <Group grow><NumberInput label="Table number" min={1} max={9999} value={f.number} onChange={(v) => setF({ ...f, number: v })} required data-autofocus /><NumberInput label="Seats" min={1} max={50} value={f.capacity} onChange={(v) => setF({ ...f, capacity: v })} required /></Group>
          <div><Text size="sm" fw={500} mb={4}>Shape</Text><SegmentedControl fullWidth value={f.shape} onChange={(shape) => setF({ ...f, shape })} data={[{ value: 'square', label: 'Square' }, { value: 'round', label: 'Round' }, { value: 'rect', label: 'Long' }]} /></div>
          <Group grow><Select label="Floor" allowDeselect={false} value={f.floor} onChange={(floor) => setF({ ...f, floor })} data={floors.map((x) => ({ value: x._id, label: x.name }))} /><TextInput label="Section" placeholder="Window side" maxLength={40} value={f.section} onChange={(e) => setF({ ...f, section: e.currentTarget.value })} /></Group>
          <Group justify="space-between">{t._id ? <Button variant="subtle" color="red" onClick={() => setRemove(true)}>Delete</Button> : <span />}<Button type="submit" loading={send.isPending}>Save table</Button></Group>
        </Stack>
      </form>
      <Confirm opened={remove} onClose={() => setRemove(false)} title={`Delete table ${t.number}?`} action="Delete table" onConfirm={() => send.mutateAsync({ url: `/tables/${t._id}`, method: 'delete' }).then(() => true, () => false)}>Past orders keep their table number.</Confirm>
    </Modal>
  );
}
function FloorForm({ floor, onClose }) {
  const [name, setName] = useState(floor.name || '');
  const send = useSend({ refresh: ['tables'], onSuccess: onClose });
  return (
    <Modal opened onClose={onClose} title={floor._id ? 'Edit floor' : 'Add a floor'} size="sm">
      <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: `/tables/floors${floor._id ? `/${floor._id}` : ''}`, method: floor._id ? 'put' : 'post', data: { name } }); }}>
        <Stack><TextInput label="Name" placeholder="Terrace" value={name} onChange={(e) => setName(e.currentTarget.value)} required data-autofocus /><Group justify="space-between">{floor._id ? <Button variant="subtle" color="red" onClick={() => send.mutate({ url: `/tables/floors/${floor._id}`, method: 'delete' })}>Delete floor</Button> : <span />}<Button type="submit" loading={send.isPending}>Save</Button></Group></Stack>
      </form>
    </Modal>
  );
}

export default function Tables() {
  const can = useCan();
  const now = useNow();
  const small = useMediaQuery('(max-width: 720px)');
  const [view, setView] = useState(null);
  const [floorId, setFloor] = useState(null);
  const [edit, setEdit] = useState(false);
  const [open, setOpen] = useState(null);
  const [form, setForm] = useState(null);
  const [floorForm, setFloorForm] = useState(null);
  const q = useGet('/tables', undefined, { refetchInterval: 60000 });
  const floorsQ = useGet('/tables/floors');
  const floors = floorsQ.data || [];
  const move = useSend({ refresh: ['tables'] });
  const mode = view || (small ? 'list' : 'plan');
  const current = floors.find((f) => f._id === floorId) || floors[0];
  const all = q.data || [];
  const here = all.filter((t) => (t.floor || floors[0]?._id) === current?._id);
  const picked = all.find((t) => t._id === open);
  const count = (s) => all.filter((t) => t.status === s).length;
  const place = (t, p) => move.mutate({ url: '/tables/layout', method: 'put', data: { tables: [{ id: t._id, ...p }] } });
  return (
    <>
      <PageHead title="Tables" note={all.length ? `${count('occupied')} of ${all.length} in use${count('cleaning') ? `, ${count('cleaning')} to clean` : ''}` : undefined}>
        <SegmentedControl value={mode} onChange={setView} data={[{ value: 'plan', label: 'Floor plan' }, { value: 'list', label: 'List' }]} />
        {can('manage_floors') && (edit ? <><Button variant="default" onClick={() => setFloorForm({})}>Add floor</Button><Button variant="light" leftSection={<Plus size={16} />} onClick={() => setForm({ floor: current?._id })}>Add table</Button><Button onClick={() => setEdit(false)}>Done</Button></> : <Button variant="default" leftSection={<Pencil size={16} />} onClick={() => { setEdit(true); setView('plan'); }}>Edit floor plan</Button>)}
      </PageHead>
      {edit && <Alert mb="sm" color="blue">Drag tables to match your room, or select one and use the arrow keys. Click a table to change its seats or shape. Changes save as you go.</Alert>}
      <Loaded query={floorsQ.data ? q : floorsQ}>{() => (
        <Tabs className="floor-wrap" value={current?._id} onChange={setFloor}>
          <Group justify="space-between" className="floor-top" wrap="nowrap">
            <Tabs.List>{floors.map((f) => <Tabs.Tab key={f._id} value={f._id} onDoubleClick={() => edit && setFloorForm(f)}>{f.name}{edit && f._id === current?._id && <Pencil size={12} style={{ marginLeft: 6 }} role="button" aria-label="Rename floor" onClick={() => setFloorForm(f)} />}</Tabs.Tab>)}</Tabs.List>
            <ul className="legend hide-md">{Object.entries(STATE).map(([k, v]) => <li key={k}><i className={`dot is-${k}`} />{v}</li>)}</ul>
          </Group>
          <Tabs.Panel value={current?._id || 'none'}>
          {!here.length ? <Empty icon={LayoutGrid} title="No tables on this floor" action={can('manage_floors') && <Button onClick={() => setForm({ floor: current?._id })}>Add a table</Button>} /> : mode === 'plan' ? (
            <Plan tables={here} now={now} edit={edit} onPick={(x) => (edit ? setForm(x) : setOpen(x._id))} onMove={place} />
          ) : (
            <ul className="tlist">{here.map((t) => { const s = stateOf(t); return <li key={t._id}><button type="button" onClick={() => setOpen(t._id)}><i className={`dot is-${s}`} /><strong>{t.number}</strong><span>{STATE[s]}<small>{t.orders.length ? `${elapsed(t.orders[0].createdAt, now)}, ${t.orders[0].waiterName || ''}` : t.nextReservation ? `${t.nextReservation.name}, ${time(t.nextReservation.startAt)}` : plural(t.capacity, 'seat')}</small></span>{t.orders.length > 0 && <b className={minutesSince(t.orders[0].createdAt, now) > 90 ? 't-red' : ''}>{money(t.openTotal)}</b>}</button></li>; })}</ul>
          )}
          </Tabs.Panel>
        </Tabs>
      )}</Loaded>
      <Drawer opened={Boolean(picked)} onClose={() => setOpen(null)} position="right" size={400} title={picked ? `Table ${picked.number}` : ''}>{picked && <TablePanel key={picked._id} t={picked} tables={all} onClose={() => setOpen(null)} onEdit={(t) => { setOpen(null); setForm(t); }} />}</Drawer>
      {form && <TableForm t={form} floors={floors} next={Math.max(0, ...all.map((t) => t.number)) + 1} onClose={() => setForm(null)} />}
      {floorForm && <FloorForm floor={floorForm} onClose={() => setFloorForm(null)} />}
    </>
  );
}
