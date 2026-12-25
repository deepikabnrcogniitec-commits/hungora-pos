import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { Button, Modal, PasswordInput, Stack, Text, TextInput } from '@mantine/core';
import { io } from 'socket.io-client';
import { API_URL, codeOf, endSession, getBranch, getToken, http, messageOf, onSessionEnd, refreshSession, setBranch, setToken } from '../lib/api';
import { toastError, useGet } from '../lib/data';
import { setClock, setCurrency } from '../lib/format';
import { chime } from '../lib/sound';
import { ApprovalContext, AuthContext, LiveContext, SettingsContext, useAuth, useSettings } from '../lib/session';

export function AuthProvider({ children }) {
  const qc = useQueryClient();
  const [user, setUser] = useState(undefined); // undefined while checking, null when signed out

  const end = useCallback(() => { setToken(null); setUser(null); qc.clear(); }, [qc]);
  useEffect(() => {
    onSessionEnd(end);
    refreshSession().then(setUser).catch(() => setUser(null));
  }, [end]);

  const value = useMemo(() => {
    const set = new Set(user?.permissions);
    return {
      user, loading: user === undefined, can: (...p) => p.some((x) => set.has(x)),
      start: ({ token, user: u }) => { setToken(token); setUser(u); },
      update: setUser,
      logout: async () => { await http.post('/auth/logout').catch(() => {}); end(); },
      switchBranch: async (id) => {
        setBranch(id);
        const { data } = await http.get('/auth/me');
        qc.clear();
        setUser(data);
      },
    };
  }, [user, end, qc]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function SettingsProvider({ children }) {
  const { user } = useAuth();
  const { data } = useGet(user && !user.mustChangePassword ? '/settings' : null, undefined, { staleTime: 60000 });
  // Set while rendering, not in an effect: pages read today's date on their first render.
  setClock(data?.day);
  setCurrency(data?.currency);
  return <SettingsContext.Provider value={user ? data : undefined}>{children}</SettingsContext.Provider>;
}

/** Server event to the groups of data it makes out of date. */
const REFRESH = {
  'order:new': ['orders', 'tables', 'dashboard', 'kots'], 'order:updated': ['orders', 'tables', 'dashboard'], 'kot:new': ['kots', 'dashboard'], 'kot:updated': ['kots', 'dashboard'],
  'table:updated': ['tables', 'dashboard'], 'reservation:updated': ['tables'], 'payment:new': ['orders', 'dashboard', 'cash', 'reports', 'customers'], 'online:new': ['orders', 'dashboard'],
  'menu:updated': ['menu', 'kots'], 'settings:updated': ['settings'], 'inventory:updated': ['inventory', 'dashboard'], 'integration:log': ['aggregator'], notification: ['notifications'], 'print:job': ['print'],
};

export function LiveProvider({ children }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const settings = useSettings();
  const [online, setOnline] = useState(true);
  const listeners = useRef(new Map());
  const wantSound = useRef(true);
  useEffect(() => { wantSound.current = settings?.notifications?.sound !== false; }, [settings]);

  const key = user && !user.mustChangePassword ? `${user.id}:${user.activeBranch}` : null;
  useEffect(() => {
    if (!key) return undefined;
    const socket = io(API_URL || window.location.origin, { auth: (cb) => cb({ token: getToken(), branch: getBranch() || undefined }), reconnectionDelayMax: 5000 });
    // Bursts of events (one order touches several lists) become a single refresh.
    const waiting = new Set();
    let timer;
    const refresh = (groups) => {
      groups.forEach((g) => waiting.add(g));
      timer ||= setTimeout(() => { timer = null; waiting.forEach((g) => qc.invalidateQueries({ queryKey: [g] })); waiting.clear(); }, 120);
    };
    let dropped = false;
    socket.on('connect', () => { setOnline(true); if (dropped) qc.invalidateQueries(); dropped = false; });
    socket.on('disconnect', (reason) => { dropped = true; setOnline(false); if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 1500); });
    socket.on('connect_error', async (e) => {
      setOnline(false);
      dropped = true;
      if (e.data) await refreshSession().then(() => setTimeout(() => socket.connect(), 500)).catch((x) => { if (x.response?.status === 401) endSession(); });
    });
    socket.onAny((event, payload) => {
      if (REFRESH[event]) refresh(REFRESH[event]);
      // Kitchen tickets have their own screen and sound, so they only go to the bell.
      if (event === 'notification' && payload.type !== 'new_order') {
        notifications.show({ closeButtonProps: { 'aria-label': 'Dismiss' }, title: payload.title, message: payload.body, color: { low_stock: 'red', refund: 'red', kitchen_ready: 'green' }[payload.type] || 'blue', autoClose: 5000 });
        if (wantSound.current) chime(payload.type === 'kitchen_ready' ? 'ready' : payload.type === 'online_order' ? 'alert' : 'new');
      }
      if (event === 'print:job' && payload.status === 'failed') notifications.show({ closeButtonProps: { 'aria-label': 'Dismiss' }, color: 'red', title: `${payload.printerName} did not print`, message: `${payload.title}: ${payload.error}`, autoClose: 10000 });
      listeners.current.get(event)?.forEach((fn) => fn(payload));
    });
    return () => { clearTimeout(timer); socket.close(); };
  }, [key, qc]);

  const value = useMemo(() => ({
    online,
    on: (event, fn) => {
      if (!listeners.current.has(event)) listeners.current.set(event, new Set());
      listeners.current.get(event).add(fn);
      return () => listeners.current.get(event).delete(fn);
    },
  }), [online]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

/** Runs an action, and if the server says a manager must approve it, asks for their sign-in and tries again. */
export function ApprovalProvider({ children }) {
  const [ask, setAsk] = useState(null);
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (action) => {
    try { return await action(); } catch (e) {
      if (codeOf(e) !== 'APPROVAL_REQUIRED') { toastError(e); return undefined; }
      return new Promise((resolve) => { setForm({ username: '', password: '' }); setError(''); setAsk({ action, resolve }); });
    }
  }, []);
  const submit = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setBusy(true);
    try {
      const result = await ask.action(form);
      ask.resolve(result);
      setAsk(null);
    } catch (err) {
      if (['APPROVAL_FAILED', 'APPROVAL_REQUIRED'].includes(codeOf(err))) setError(messageOf(err));
      else { toastError(err); ask.resolve(undefined); setAsk(null); }
    } finally { setBusy(false); }
  };
  return (
    <ApprovalContext.Provider value={run}>
      {children}
      <Modal opened={Boolean(ask)} onClose={() => { ask.resolve(undefined); setAsk(null); }} title="Manager approval" size="sm" zIndex={400}>
        <form onSubmit={submit}>
          <Stack>
            <Text size="sm" c="gray.7">Your role cannot do this alone. A manager can approve it by signing here.</Text>
            <TextInput label="Manager username" value={form.username} onChange={(e) => setForm({ ...form, username: e.currentTarget.value })} data-autofocus required autoComplete="off" />
            <PasswordInput label="Password" value={form.password} onChange={(e) => setForm({ ...form, password: e.currentTarget.value })} required error={error} autoComplete="off" />
            <Button type="submit" loading={busy}>Approve</Button>
          </Stack>
        </form>
      </Modal>
    </ApprovalContext.Provider>
  );
}
