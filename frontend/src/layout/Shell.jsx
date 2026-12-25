import { useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { ActionIcon, Button, Drawer, Indicator, Menu, Popover, Select, Text, Tooltip } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Bell, ChevronsLeft, ChevronsRight, LogOut, Menu as Burger, UserRound, Volume2, VolumeX, WifiOff } from 'lucide-react';
import Brand from '../components/Brand';
import { NoticeList } from '../components/NoticeList';
import { NAV } from '../lib/nav';
import { useAuth, useLive } from '../lib/session';
import { toastError, toastOk, useGet } from '../lib/data';
import { http } from '../lib/api';
import { useNow, useStored } from '../lib/hooks';
import { day, ROLE_NAMES, time } from '../lib/format';
import { setSound, soundOn } from '../lib/sound';

function NavList({ slim, onPick }) {
  const { can } = useAuth();
  const online = useGet(can('view_online_orders') ? '/orders/online' : null, undefined, { staleTime: 60000 });
  const waiting = online.data?.filter((o) => o.platformStatus === 'new').length;
  return (
    <nav aria-label="Main">
      {NAV.map((g) => ({ ...g, items: g.items.filter((i) => can(...i.any)) })).filter((g) => g.items.length).map((g) => (
        <div key={g.group} className="nav-group">
          <span className="nav-title">{g.group}</span>
          {g.items.map(({ to, label, icon: Icon }) => (
            <Tooltip key={to} label={label} position="right" disabled={!slim}>
              <NavLink to={to} onClick={onPick} aria-label={label}>
                <Icon size={18} strokeWidth={1.9} /><span>{label}</span>
                {to === '/online-orders' && waiting > 0 && <b>{waiting}</b>}
              </NavLink>
            </Tooltip>
          ))}
        </div>
      ))}
    </nav>
  );
}

function Clock() {
  const now = useNow(10000);
  return <span className="clock hide-md">{day(now)} <b>{time(now)}</b></span>;
}

/** Marks a practice restaurant on every page, and tops up its records before a demo. */
function SampleTag() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const fill = useMutation({
    mutationFn: () => http.post('/settings/sample-records', null, { timeout: 180000 }).then((r) => r.data),
    onSuccess: ({ bills }) => { setOpen(false); qc.invalidateQueries(); toastOk(bills ? `Added ${bills} sample bills and today's activity` : 'Everything is up to date'); },
    onError: toastError,
  });
  return (
    <Popover opened={open} onChange={setOpen} width={290} position="bottom-start" shadow="md">
      <Popover.Target><button type="button" className="sample-tag" aria-label="Sample data" onClick={() => setOpen(!open)}>Sample<span className="hide-sm">&nbsp;data</span></button></Popover.Target>
      <Popover.Dropdown>
        <Text size="sm">This is a practice restaurant. Nothing here is real. The README explains how to start your own.</Text>
        {can('manage_users', 'manage_settings') && <><Text size="sm" mt="xs">Before a demo, fill in the past week and today: bills, kitchen tickets, bookings and stock. Your own changes stay.</Text><Button mt="sm" size="sm" fullWidth loading={fill.isPending} onClick={() => fill.mutate()}>Add fresh sample records</Button></>}
      </Popover.Dropdown>
    </Popover>
  );
}

export default function Shell() {
  const { user, logout, switchBranch } = useAuth();
  const { online } = useLive();
  const [slim, setSlim] = useStored('slim', false);
  const [open, setOpen] = useState(false);
  const [bell, setBell] = useState(false);
  const [sound, setSoundState] = useState(soundOn);
  const go = useNavigate();
  const at = useLocation();
  const notices = useGet('/notifications', { limit: 8 });
  const tight = at.pathname === '/pos' || at.pathname.startsWith('/order-entry');
  const many = new Set(user.branches.map((b) => b.restaurant?._id)).size > 1;

  return (
    <div className={`shell ${slim ? 'is-slim' : ''}`}>
      <a className="skip" href="#main">Skip to content</a>
      <aside className="side">
        <div className="side-brand"><Brand compact={slim} size={slim ? 34 : 36} /></div>
        <NavList slim={slim} />
        <button type="button" className="side-toggle" onClick={() => setSlim(!slim)} aria-label={slim ? 'Widen the menu' : 'Narrow the menu'}>{slim ? <ChevronsRight size={18} /> : <><ChevronsLeft size={18} /><span>Narrow menu</span></>}</button>
      </aside>
      <Drawer opened={open} onClose={() => setOpen(false)} size={264} withCloseButton={false} classNames={{ content: 'side-drawer', body: 'side-drawer-body' }}>
        <div className="side-brand"><Brand size={36} /></div>
        <NavList onPick={() => setOpen(false)} />
      </Drawer>

      <div className="stage">
        <header className="top">
          <ActionIcon variant="subtle" color="gray" className="only-md" onClick={() => setOpen(true)} aria-label="Open the menu" size="lg"><Burger size={20} /></ActionIcon>
          {user.branches.length > 1
            ? <Select aria-label="Branch" size="sm" className="branch" allowDeselect={false} value={user.activeBranch} onChange={(v) => v && switchBranch(v).then(() => go('/'))} data={user.branches.map((b) => ({ value: b._id, label: many ? `${b.restaurant?.name}, ${b.name}` : b.name }))} comboboxProps={{ width: 260, position: 'bottom-start' }} />
            : <div className="place"><strong>{user.restaurant?.name}</strong><span className="hide-sm">{user.branches[0]?.name}</span></div>}
          {user.restaurant?.isSample && <SampleTag />}
          <div className="grow" />
          {!online && <span className="offline" role="status"><WifiOff size={15} /> Reconnecting</span>}
          <Clock />
          <Tooltip label={sound ? 'Sounds on' : 'Sounds off'}><ActionIcon variant="subtle" color="gray" size="lg" aria-label={sound ? 'Turn sounds off' : 'Turn sounds on'} onClick={() => { setSound(!sound); setSoundState(!sound); }}>{sound ? <Volume2 size={19} /> : <VolumeX size={19} />}</ActionIcon></Tooltip>
          <Popover opened={bell} onChange={setBell} width={340} position="bottom-end" shadow="md">
            <Indicator disabled={!notices.data?.unread} label={notices.data?.unread > 99 ? '99+' : notices.data?.unread} size={16} color="red" offset={5}>
              <Popover.Target><ActionIcon variant="subtle" color="gray" size="lg" aria-label={`Notifications, ${notices.data?.unread || 0} unread`} onClick={() => setBell(!bell)}><Bell size={19} /></ActionIcon></Popover.Target>
            </Indicator>
            <Popover.Dropdown p={0}><NoticeList data={notices.data} onPick={() => setBell(false)} brief /></Popover.Dropdown>
          </Popover>
          <Menu position="bottom-end" width={210} shadow="md">
            <Menu.Target><button type="button" className="me" aria-label="Your account"><span className="avatar">{user.name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span><span className="hide-md"><strong>{user.name}</strong><small>{ROLE_NAMES[user.role]}</small></span></button></Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<UserRound size={16} />} onClick={() => go('/profile')}>My profile</Menu.Item>
              <Menu.Item leftSection={<LogOut size={16} />} color="red" onClick={logout}>Sign out</Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </header>
        <main id="main" tabIndex={-1} className={tight ? 'main-tight' : 'main'}><Outlet /></main>
      </div>
    </div>
  );
}
