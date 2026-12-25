import { useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ActionIcon, Button, Drawer, Group, Kbd, Modal, NumberInput, SegmentedControl, Select, Switch, Text, Textarea, TextInput, Tooltip } from '@mantine/core';
import { useHotkeys, useMediaQuery } from '@mantine/hooks';
import { CircleHelp, Minus, PauseCircle, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { Empty, Loaded, PageHead, Pill, VegMark } from '../../components/ui';
import CustomerPick from '../../components/CustomerPick';
import ItemDialog from './ItemDialog';
import { addLine, estimate, lineDetail, linePrice, toApi } from './cart';
import { useGet, useSend } from '../../lib/data';
import { useCan, useSettings } from '../../lib/session';
import { fileUrl } from '../../lib/api';
import { ago, label, money, ORDER_TYPES, plural, price } from '../../lib/format';

const readDraft = () => { try { return JSON.parse(sessionStorage.getItem('hss.draft')) || {}; } catch { return {}; } };

export default function Pos() {
  const go = useNavigate();
  const can = useCan();
  const settings = useSettings();
  const { tableId: fromPath } = useParams();
  const [query, setQuery] = useSearchParams();
  const orderId = query.get('order');
  const phone = useMediaQuery('(max-width: 900px)');
  const search = useRef(null);

  const [draft, setDraftState] = useState(() => {
    const saved = readDraft();
    const table = query.get('table') || fromPath;
    if (table && table !== saved.tableId) return { type: 'dine_in', tableId: table, cart: saved.cart || [] };
    return { type: 'dine_in', cart: [], ...saved };
  });
  const setDraft = (next) => setDraftState((d) => { const v = { ...d, ...(typeof next === 'function' ? next(d) : next) }; sessionStorage.setItem('hss.draft', JSON.stringify(v)); return v; });
  const { cart = [], type, tableId } = draft;
  const [text, setText] = useState('');
  const [cat, setCat] = useState('all');
  const [veg, setVeg] = useState(false);
  const [dialog, setDialog] = useState(null);
  const [ticket, setTicket] = useState(false);
  const [help, setHelp] = useState(false);
  const [held, setHeld] = useState(false);

  const menu = useGet('/menu', undefined, { staleTime: 60000 });
  const cats = useGet('/menu/categories', undefined, { staleTime: 60000 });
  const groups = useGet('/menu/modifier-groups', undefined, { staleTime: 60000 }).data || [];
  const tables = useGet(can('view_tables') ? '/tables' : null);
  const order = useGet(orderId ? `/orders/${orderId}` : null);
  const holds = useGet('/orders', { status: 'held', limit: 50 });
  const existing = orderId ? order.data : null;
  const table = tables.data?.find((t) => t._id === (existing ? existing.table : tableId));
  const openHere = !orderId && type === 'dine_in' ? table?.orders || [] : [];

  const items = useMemo(() => {
    const q = text.trim().toLowerCase();
    return (menu.data || []).filter((m) => (q ? m.name.toLowerCase().includes(q) || m.shortCode?.toLowerCase() === q : cat === 'all' || m.category === cat) && (!veg || m.isVeg))
      .sort((a, b) => (b.shortCode?.toLowerCase() === q) - (a.shortCode?.toLowerCase() === q) || b.available - a.available);
  }, [menu.data, text, cat, veg]);
  const shown = (cats.data || []).filter((c) => c.isActive !== false && menu.data?.some((m) => m.category === c.key));

  const clear = () => { sessionStorage.removeItem('hss.draft'); setDraftState({ type, cart: [] }); setTicket(false); };
  const leave = (id) => { clear(); if (id) go(id); else if (orderId) setQuery({}); };
  const send = useSend({ refresh: ['orders', 'tables', 'kots', 'dashboard'] });

  const pick = (item) => {
    if (!item.available) return;
    if (item.variants.length || item.modifierGroups.length) setDialog({ item });
    else setDraft((d) => ({ cart: addLine(d.cart || [], { item, variantId: null, modifiers: [], quantity: 1, notes: '' }) }));
  };
  const setLine = (i, line) => setDraft((d) => ({ cart: line ? d.cart.map((l, j) => (j === i ? line : l)) : d.cart.filter((_, j) => j !== i) }));

  /** then: 'stay' starts the next order, 'pay' opens the bill. */
  const place = ({ hold = false, then = 'stay', addTo } = {}) => {
    if (!cart.length || send.isPending) return;
    const target = addTo || orderId;
    const data = target ? { items: toApi(cart), sendToKitchen: !hold } : {
      type, items: toApi(cart), hold, tableId: type === 'dine_in' ? tableId : undefined, guests: type === 'dine_in' && draft.guests ? draft.guests : undefined, notes: draft.notes || undefined, priority: draft.priority || undefined,
      customerId: draft.customer?.customerId, customerName: draft.customer?.customerName || undefined, customerPhone: draft.customer?.customerPhone || undefined, deliveryAddress: type === 'delivery' ? draft.address : undefined,
    };
    send.mutate({ url: target ? `/orders/${target}/items` : '/orders', data }, { onSuccess: (o) => {
      if (then === 'pay') return leave(`/billing/${o._id}`);
      if (type === 'dine_in' || orderId) return leave('/tables');
      return leave();
    } });
  };
  const needs = !cart.length ? 'Add dishes' : !orderId && type === 'dine_in' && !tableId ? 'Choose a table' : !orderId && type === 'delivery' && !draft.address?.trim() ? 'Add the address' : null;
  const canPay = can('process_payment') && !needs;

  useHotkeys([
    ['/', () => search.current?.focus()], ['F2', () => !needs && !orderId && place({ hold: true })], ['F4', () => !needs && place()], ['F9', () => canPay && place({ then: 'pay' })],
    ['alt+1', () => setDraft({ type: 'dine_in' })], ['alt+2', () => setDraft({ type: 'takeaway' })], ['alt+3', () => setDraft({ type: 'delivery' })], ['shift+?', () => setHelp(true)],
  ], ['TEXTAREA']);

  const est = estimate(cart, groups, settings);
  const count = cart.reduce((s, l) => s + l.quantity, 0);
  const panel = (
    <div className="ticket">
      {existing ? (
        <div className="ticket-top"><div className="ticket-for"><strong>{existing.type === 'dine_in' ? `Table ${existing.tableNumber}` : ORDER_TYPES[existing.type]}</strong><span>Order #{existing.orderNumber}</span></div><Button size="compact-sm" variant="subtle" onClick={() => { setQuery({}); setDraft({ cart: [], tableId: null }); }}>Start a new order</Button></div>
      ) : (
        <div className="ticket-top stack">
          <SegmentedControl fullWidth value={type} onChange={(v) => setDraft({ type: v })} data={['dine_in', 'takeaway', 'delivery'].map((v) => ({ value: v, label: ORDER_TYPES[v] }))} />
          <Group gap={8} wrap="nowrap">
            {type === 'dine_in' && <><Select aria-label="Table" placeholder="Choose a table" searchable value={tableId || null} onChange={(v) => setDraft({ tableId: v })} data={(tables.data || []).filter((t) => !t.mergedInto).map((t) => ({ value: t._id, label: `Table ${t.number}${t.status === 'occupied' ? ' (in use)' : t.status === 'reserved' ? ' (reserved)' : t.status === 'cleaning' ? ' (cleaning)' : ''}` }))} style={{ flex: 1 }} />
              <NumberInput aria-label="Guests" placeholder="Guests" w={78} min={1} max={200} value={draft.guests || ''} onChange={(v) => setDraft({ guests: Number(v) || undefined })} /></>}
            <CustomerPick value={draft.customer} onChange={(customer) => setDraft((d) => ({ customer, address: customer.deliveryAddress || d.address }))} />
          </Group>
          {type === 'delivery' && <Textarea aria-label="Delivery address" placeholder="Delivery address" autosize minRows={1} maxRows={3} value={draft.address || ''} onChange={(e) => setDraft({ address: e.currentTarget.value })} />}
          {openHere.length > 0 && <div className="ticket-open"><span>This table has {plural(openHere.length, 'open bill')}</span>{openHere.map((o) => <Button key={o._id} size="compact-sm" variant="light" onClick={() => { setQuery({ order: o._id }); }}>Add to #{o.orderNumber}</Button>)}</div>}
        </div>
      )}
      <div className="ticket-body">
        {existing && existing.items.filter((i) => i.kitchenStatus !== 'cancelled').map((i) => <div key={i._id} className="tl is-sent"><b>{i.quantity}</b><span>{i.name}{(i.variantName || i.modifiers.length > 0) && <small>{[i.variantName, ...i.modifiers.map((m) => m.name)].filter(Boolean).join(', ')}</small>}</span><Pill s={i.kitchenStatus} /><em>{price(i.gross)}</em></div>)}
        {cart.map((l, i) => (
          <div key={`${l.item._id}${l.variantId}${l.modifiers}${l.notes}`} className="tl">
            <div className="qty"><button type="button" onClick={() => setLine(i, l.quantity > 1 ? { ...l, quantity: l.quantity - 1 } : null)} aria-label={l.quantity > 1 ? `One less ${l.item.name}` : `Remove ${l.item.name}`}>{l.quantity > 1 ? <Minus size={15} /> : <Trash2 size={14} />}</button><b>{l.quantity}</b><button type="button" onClick={() => setLine(i, { ...l, quantity: l.quantity + 1 })} aria-label={`One more ${l.item.name}`}><Plus size={15} /></button></div>
            <button type="button" className="tl-name" onClick={() => setDialog({ item: l.item, line: l, index: i })}>{l.item.name} <Pencil size={11} />{(lineDetail(l, groups) || l.notes) && <small>{lineDetail(l, groups)}{l.notes && <i> “{l.notes}”</i>}</small>}</button>
            <em>{price(linePrice(l, groups) * l.quantity)}</em>
          </div>
        ))}
        {!cart.length && <Empty title={existing ? 'Add more dishes' : 'The order is empty'}>Tap a dish, or press <Kbd size="xs">/</Kbd> to search.</Empty>}
      </div>
      <div className="ticket-foot">
        {!existing && cart.length > 0 && <Group gap={8} wrap="nowrap"><TextInput aria-label="Order note" placeholder="Order note" size="xs" value={draft.notes || ''} maxLength={300} onChange={(e) => setDraft({ notes: e.currentTarget.value })} style={{ flex: 1 }} /><Switch size="sm" label="Rush" checked={Boolean(draft.priority)} onChange={(e) => setDraft({ priority: e.currentTarget.checked })} /></Group>}
        <div className="ticket-sum"><span>{plural(count, 'item')}</span><span>{est.total > est.items ? <>{money(est.items)} + GST</> : 'GST included'}</span><strong>{money(est.total)}</strong></div>
        <div className="ticket-actions">
          {!orderId && <Tooltip label="Hold (F2)"><Button variant="default" size="md" px={13} disabled={Boolean(needs)} onClick={() => place({ hold: true })} aria-label="Hold order"><PauseCircle size={19} /></Button></Tooltip>}
          {can('process_payment') && <Button variant={type === 'dine_in' || orderId ? 'light' : 'filled'} size="md" disabled={!canPay} loading={send.isPending} onClick={() => place({ then: 'pay' })}>Send and bill</Button>}
          <Button color="gold.5" c="blue.9" size="md" className="grow" disabled={Boolean(needs)} loading={send.isPending} onClick={() => place()}>{needs || 'Send to kitchen'}</Button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="pos">
      <div className="pos-menu">
        <div className="pos-bar">
          <div className="sr-only"><PageHead title="New order" /></div>
          <TextInput ref={search} className="grow" leftSection={<Search size={17} />} placeholder="Search dishes or type a code" aria-label="Search the menu" value={text} onChange={(e) => setText(e.currentTarget.value)}
            rightSection={text ? <ActionIcon variant="subtle" color="gray" onClick={() => setText('')} aria-label="Clear search"><X size={15} /></ActionIcon> : <Kbd size="xs" className="hide-sm">/</Kbd>}
            onKeyDown={(e) => { if (e.key === 'Enter' && items[0]) { pick(items[0]); setText(''); } if (e.key === 'Escape') { setText(''); e.currentTarget.blur(); } }} />
          <Switch label="Veg" color="green" checked={veg} onChange={(e) => setVeg(e.currentTarget.checked)} />
          <Button variant="default" onClick={() => setHeld(true)} disabled={!holds.data?.total}>Held{holds.data?.total ? ` (${holds.data.total})` : ''}</Button>
          <Tooltip label="Keyboard shortcuts"><ActionIcon variant="subtle" color="gray" size="lg" className="hide-sm" onClick={() => setHelp(true)} aria-label="Keyboard shortcuts"><CircleHelp size={19} /></ActionIcon></Tooltip>
        </div>
        <div className="pos-cats" role="tablist" aria-label="Menu categories">
          {[{ key: 'all', name: 'All' }, ...shown].map((c) => <button key={c.key} type="button" role="tab" aria-selected={!text && cat === c.key} onClick={() => { setCat(c.key); setText(''); }}>{c.name}</button>)}
        </div>
        <div className="pos-grid">
          <Loaded query={menu} empty={<Empty title="The menu is empty" action={can('manage_menu') && <Button onClick={() => go('/admin/menu')}>Add dishes</Button>}>Dishes you add in Menu appear here.</Empty>}>{() => (items.length ? items.map((m) => (
            <button key={m._id} type="button" className={`dish ${m.image ? 'has-img' : ''}`} disabled={!m.available} onClick={() => pick(m)}>
              {m.image && <img src={fileUrl(m.image)} alt="" loading="lazy" />}
              <span className="dish-name"><VegMark veg={m.isVeg} egg={m.containsEgg} />{m.name}</span>
              <span className="dish-foot"><b>{m.variants.length ? `from ${price(Math.min(...m.variants.map((v) => v.livePrice)))}` : price(m.livePrice)}</b>{!m.available ? <small className="t-red">Sold out</small> : m.happyHourActive ? <small className="t-gold">Happy hour</small> : m.shortCode ? <small>{m.shortCode}</small> : null}</span>
              {cart.some((l) => l.item._id === m._id) && <i className="dish-count">{cart.filter((l) => l.item._id === m._id).reduce((s, l) => s + l.quantity, 0)}</i>}
            </button>
          )) : <Empty icon={Search} title={`Nothing matches “${text || label(cat)}”`} />)}</Loaded>
        </div>
      </div>
      {phone ? (
        <>
          <button type="button" className="pos-pull" onClick={() => setTicket(true)}><span>{plural(count, 'item')}{table ? `, table ${table.number}` : ''}</span><b>{money(est.total)}</b><span>Review order</span></button>
          <Drawer opened={ticket} onClose={() => setTicket(false)} position="bottom" size="88%" title="Order" classNames={{ body: 'ticket-drawer' }}>{panel}</Drawer>
        </>
      ) : <aside className="pos-ticket" aria-label="Current order">{panel}</aside>}

      {dialog && <ItemDialog {...dialog} groups={groups} onClose={() => setDialog(null)} onSave={(l) => { if (dialog.line) setLine(dialog.index, l); else setDraft((d) => ({ cart: addLine(d.cart || [], l) })); setDialog(null); }} />}
      <Modal opened={held} onClose={() => setHeld(false)} title="Held orders">
        {holds.data?.items.map((o) => (
          <Group key={o._id} justify="space-between" py={8} className="rule">
            <div><Text fw={600}>#{o.orderNumber}, {o.type === 'dine_in' ? `Table ${o.tableNumber}` : ORDER_TYPES[o.type]}</Text><Text size="xs" c="gray.6">{o.customerName ? `${o.customerName}, ` : ''}{o.items.map((i) => `${i.quantity} ${i.name}`).join(', ').slice(0, 70)}. Held {ago(o.createdAt)}</Text></div>
            <Button size="xs" onClick={() => send.mutate({ url: `/orders/${o._id}/resume`, data: {} }, { onSuccess: () => { setHeld(false); if (o.type !== 'dine_in' && can('process_payment')) go(`/billing/${o._id}`); } })}>Resume and send</Button>
          </Group>
        ))}
      </Modal>
      <Modal opened={help} onClose={() => setHelp(false)} title="Keyboard shortcuts" size="sm">
        <dl className="facts">{[['/', 'Search the menu'], ['Enter', 'Add the first match'], ['F2', 'Hold the order'], ['F4', 'Send to kitchen'], ['F9', 'Send and bill'], ['Alt 1, 2, 3', 'Dine-in, takeaway, delivery'], ['?', 'This list']].map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt><Kbd>{k}</Kbd></dt><dd>{v}</dd></div>)}</dl>
      </Modal>
    </div>
  );
}
