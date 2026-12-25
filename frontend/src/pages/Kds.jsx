import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Check, Flame, ListChecks, LogOut, Maximize, Minimize, Undo2, Volume2, VolumeX, WifiOff } from 'lucide-react';
import { Loaded } from '../components/ui';
import { useGet, useSend } from '../lib/data';
import { useCan, useLive } from '../lib/session';
import { useNow } from '../lib/hooks';
import { homeFor } from '../lib/nav';
import { label, ORDER_TYPES, PLATFORMS, time } from '../lib/format';
import { chime, setSound, soundOn } from '../lib/sound';

const LANES = [{ key: 'new', name: 'New', has: ['new', 'accepted'], next: 'preparing', action: 'Start cooking' }, { key: 'cook', name: 'Cooking', has: ['preparing'], next: 'ready', action: 'Ready' }, { key: 'ready', name: 'Ready to serve', has: ['ready'], next: 'served', action: 'Served' }];
const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const left = (i) => i.quantity - i.cancelledQty;

function Ticket({ k, lane, now, warn, late, busy, onStatus, onPriority, canAct }) {
  const age = now - new Date(k.createdAt);
  const tone = lane.key === 'ready' ? 'ready' : age > late * 60000 ? 'late' : age > warn * 60000 ? 'warn' : 'ok';
  return (
    <article className={`kot kot-${tone} ${k.priority ? 'is-rush' : ''}`} aria-label={`Ticket ${k.number}`}>
      <header>
        <div><strong>{k.tableNumber ? `T${k.tableNumber}` : PLATFORMS[k.platform] || (k.platform ? label(k.platform) : ORDER_TYPES[k.orderType])}</strong><span>KOT {k.number}{k.isAddition ? ', add-on' : ''}</span></div>
        <time title={`Placed at ${time(k.createdAt)}`}>{lane.key === 'ready' ? clock(now - new Date(k.readyAt || k.createdAt)) : clock(age)}</time>
      </header>
      {(k.priority || tone === 'late' || k.status === 'accepted') && <div className="kot-flag">{k.priority && <span><Flame size={14} /> Rush</span>}{k.status === 'accepted' && <span><Check size={14} /> Accepted</span>}{tone === 'late' && <span>Late</span>}</div>}
      <ul>{k.items.map((i) => {
        const gone = i.status === 'cancelled' || left(i) <= 0;
        const done = ['ready', 'served'].includes(i.status);
        return (
          <li key={i._id}><button type="button" disabled={gone || !canAct || busy || lane.key === 'ready'} aria-pressed={done} className={gone ? 'is-gone' : done ? 'is-done' : ''} onClick={() => onStatus(k, done ? 'preparing' : 'ready', [i._id])}>
            <b>{gone ? i.quantity : left(i)}</b><span>{i.name}{i.variantName ? ` (${i.variantName})` : ''}{i.comboOf && <small>{i.comboOf}</small>}{i.modifiers.length > 0 && <small>{i.modifiers.join(', ')}</small>}{i.notes && <em>{i.notes}</em>}{gone && <em>Cancelled</em>}</span>{done && !gone && <Check size={20} strokeWidth={3} />}
          </button></li>
        );
      })}</ul>
      {k.notes && <p>{k.notes}</p>}
      {canAct && <footer>{lane.key !== 'ready' && <button type="button" className="ghost" onClick={() => onPriority(k)} aria-pressed={k.priority} aria-label="Rush"><Flame size={18} /></button>}{k.status === 'new' && <button type="button" className="ghost" disabled={busy} onClick={() => onStatus(k, 'accepted')} aria-label="Accept ticket" title="Accept"><Check size={18} /></button>}<button type="button" className="go" disabled={busy} onClick={() => onStatus(k, lane.next)}>{lane.action}</button></footer>}
    </article>
  );
}

export default function Kds() {
  const can = useCan();
  const { online, on } = useLive();
  const now = useNow(1000);
  const [query, setQuery] = useSearchParams();
  const station = query.get('station') || '';
  const [view, setView] = useState('live');
  const [tab, setTab] = useState('new');
  const [sound, setS] = useState(soundOn);
  const [full, setFull] = useState(false);
  const [totals, setTotals] = useState(false);
  const q = useGet('/kots/board', station ? { station } : {}, { refetchInterval: 30000, staleTime: 0 });
  const send = useSend({ refresh: ['kots', 'orders'] });
  const canAct = can('update_kitchen_status');
  const kots = useMemo(() => q.data?.kots || [], [q.data]);

  useEffect(() => { document.title = 'Kitchen display | H-smart Serve by Hungora'; }, []);
  useEffect(() => on('kot:new', (k) => { if (!station || String(k.station) === station) chime(k.priority ? 'alert' : 'new'); }), [on, station]);
  useEffect(() => { const f = () => setFull(Boolean(document.fullscreenElement)); document.addEventListener('fullscreenchange', f); return () => document.removeEventListener('fullscreenchange', f); }, []);
  // Keep a wall-mounted screen awake where the browser allows it.
  useEffect(() => { let lock; const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => {}); }; get(); document.addEventListener('visibilitychange', get); return () => { document.removeEventListener('visibilitychange', get); lock?.release(); }; }, []);

  const status = (k, s, itemIds) => send.mutate({ url: `/kots/${k._id}/status`, method: 'patch', data: { status: s, itemIds } });
  const rush = (k) => send.mutate({ url: `/kots/${k._id}/priority`, method: 'patch', data: { priority: !k.priority } });
  const allDay = useMemo(() => {
    const m = new Map();
    kots.filter((k) => ['new', 'accepted', 'preparing'].includes(k.status)).forEach((k) => k.items.filter((i) => !['ready', 'served', 'cancelled'].includes(i.status)).forEach((i) => { const n = i.name + (i.variantName ? ` (${i.variantName})` : ''); m.set(n, (m.get(n) || 0) + left(i)); }));
    return [...m].sort((a, b) => b[1] - a[1]);
  }, [kots]);
  const done = kots.filter((k) => ['served', 'cancelled'].includes(k.status)).reverse();

  return (
    <div className="kds">
      <header className="kds-top">
        <img src="/hungora-mark.svg" alt="Hungora" width="34" /><h1>Kitchen</h1>
        <nav aria-label="Stations"><button type="button" aria-pressed={!station} onClick={() => setQuery({})}>All stations</button>{q.data?.stations.map((s) => <button key={s._id} type="button" aria-pressed={station === s._id} onClick={() => setQuery({ station: s._id })}>{s.name}</button>)}</nav>
        <div className="grow" />
        {!online && <span className="kds-off" role="status"><WifiOff size={16} /> Reconnecting</span>}
        <b className="kds-clock">{time(now)}</b>
        <button type="button" className="kds-icon" aria-pressed={totals} onClick={() => setTotals(!totals)}><ListChecks size={19} /><span>Totals</span></button>
        <button type="button" className="kds-icon" aria-pressed={view === 'done'} onClick={() => setView(view === 'done' ? 'live' : 'done')}><Undo2 size={19} /><span>Recall</span></button>
        <button type="button" className="kds-icon" onClick={() => { setSound(!sound); setS(!sound); }} aria-label={sound ? 'Turn sound off' : 'Turn sound on'}>{sound ? <Volume2 size={19} /> : <VolumeX size={19} />}</button>
        <button type="button" className="kds-icon" onClick={() => (full ? document.exitFullscreen() : document.documentElement.requestFullscreen?.())} aria-label={full ? 'Leave full screen' : 'Full screen'}>{full ? <Minimize size={19} /> : <Maximize size={19} />}</button>
        <Link className="kds-icon" to={homeFor((...p) => can(...p) && !p.includes('view_kitchen'))} aria-label="Leave the kitchen display"><LogOut size={19} /></Link>
      </header>
      <Loaded query={q}>{(d) => (view === 'done' ? (
        <div className="kds-done"><h2>Finished in the last 30 minutes</h2>{!done.length && <p>Nothing to bring back.</p>}
          {done.map((k) => <div key={k._id}><strong>{k.tableNumber ? `T${k.tableNumber}` : ORDER_TYPES[k.orderType]}</strong><span>KOT {k.number}: {k.items.map((i) => `${i.quantity} ${i.name}`).join(', ')}</span><em>{label(k.status)} {time(k.servedAt || k.cancelledAt)}</em>{canAct && k.status === 'served' && <button type="button" onClick={() => status(k, 'preparing')}>Bring back</button>}</div>)}</div>
      ) : (
        <div className={`kds-body ${totals ? 'with-totals' : ''}`}>
          <div className="kds-tabs" role="tablist">{LANES.map((l) => <button key={l.key} type="button" role="tab" aria-selected={tab === l.key} onClick={() => setTab(l.key)}>{l.name} <b>{kots.filter((k) => l.has.includes(k.status)).length}</b></button>)}</div>
          <div className="kds-lanes">{LANES.map((l) => { const list = kots.filter((k) => l.has.includes(k.status)); return (
            <section key={l.key} className={`lane lane-${l.key} ${tab === l.key ? 'is-on' : ''}`} aria-label={l.name}><h2>{l.name}<b>{list.length}</b></h2>
              <div className="lane-list">{list.map((k) => <Ticket key={k._id} k={k} lane={l} now={now} warn={d.warnMinutes} late={d.lateMinutes} busy={send.isPending && send.variables?.url.includes(k._id)} onStatus={status} onPriority={rush} canAct={canAct} />)}{!list.length && <p className="lane-none">{l.key === 'new' ? 'No new tickets' : l.key === 'cook' ? 'Nothing cooking' : 'Nothing waiting'}</p>}</div>
            </section>
          ); })}</div>
          {totals && <aside className="kds-totals" aria-label="Total still to cook"><h2>Still to cook</h2><ul>{allDay.map(([n, c]) => <li key={n}><b>{c}</b>{n}</li>)}{!allDay.length && <li>All clear</li>}</ul></aside>}
        </div>
      ))}</Loaded>
    </div>
  );
}
