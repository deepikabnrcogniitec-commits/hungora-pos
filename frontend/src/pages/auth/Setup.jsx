import { useEffect, useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Alert, Button, NumberInput, SimpleGrid, Stack, Switch, Text, TextInput } from '@mantine/core';
import { useMutation } from '@tanstack/react-query';
import { ArrowLeft, ArrowRight, ChefHat, Store } from 'lucide-react';
import { useAuth } from '../../lib/session';
import { useGet } from '../../lib/data';
import { http, messageOf } from '../../lib/api';
import { ROLE_NAMES } from '../../lib/format';
import { AuthFrame, Splash } from '../../components/ui';
import PasswordPair from '../../components/PasswordPair';

const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/i;
const PHONE = /^\+?[0-9]{7,15}$/;
const USERNAME = /^[a-z0-9._-]{3,40}$/i;
const PRACTICE = ['manager', 'cashier', 'waiter', 'kitchen', 'stock'];
const PRACTICE_ROLE = { kitchen: 'kitchen_staff', stock: 'inventory_manager' };

const Steps = ({ at, of }) => <div className="steps">{Array.from({ length: of }, (_, i) => <i key={i} className={i < at ? 'on' : ''} />)}<span>Step {at} of {of}</span></div>;

function Start({ value, name, icon: Icon, title, children, onPick }) {
  return <label className="start"><input type="radio" name="start" aria-label={title} checked={value === name} onChange={() => onPick(name)} /><Icon size={26} strokeWidth={1.7} /><span><strong>{title}</strong><small>{children}</small></span><i /></label>;
}

export default function Setup() {
  const { user, start } = useAuth();
  const state = useGet('/auth/setup');
  const [step, setStep] = useState(1);
  const [kind, setKind] = useState('own');
  const [done, setDone] = useState(null);
  // The server prints a link that already carries the code.
  const [f, setF] = useState(() => ({ setupToken: new URLSearchParams(window.location.hash.slice(1)).get('code') || '', restaurantName: '', branchName: '', phone: '', gstin: '', taxRate: 5, pricesIncludeTax: false, name: '', username: '', email: '' }));
  const [pw, setPw] = useState({ a: '', b: '' });
  useEffect(() => { if (window.location.hash) window.history.replaceState(window.history.state, '', window.location.pathname); }, []);
  const check = useMutation({ mutationFn: () => http.post('/auth/setup/check', { setupToken: f.setupToken }), onSuccess: () => setStep(2) });
  const send = useMutation({
    mutationFn: ({ url, data }) => http.post(url, data, { timeout: 180000 }).then((r) => r.data),
    onSuccess: (data) => (kind === 'sample' ? setDone(data) : start(data)),
  });
  const bind = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.currentTarget.value }) });

  if (user) return <Navigate to="/" replace />;
  if (state.isPending) return <Splash />;
  if (state.data && !state.data.needed && !done) return <Navigate to="/login" replace />;

  const sample = kind === 'sample';
  const last = sample ? 2 : 3;
  const badPhone = Boolean(f.phone) && !PHONE.test(f.phone.replace(/[\s-]/g, ''));
  const badGstin = Boolean(f.gstin) && !GSTIN.test(f.gstin.trim());
  const badUser = Boolean(f.username) && !USERNAME.test(f.username.trim());
  const frame = { wide: true, top: <Steps at={step} of={last} /> };
  const next = (label, extra) => (
    <div className="form-row">
      {step > 1 && <Button variant="default" size="md" leftSection={<ArrowLeft size={17} />} onClick={() => { send.reset(); setStep(step - 1); }} disabled={send.isPending}>Back</Button>}
      <Button type="submit" size="md" color="gold.5" c="blue.9" rightSection={step < last && <ArrowRight size={17} />} {...extra}>{label}</Button>
    </div>
  );

  if (done) {
    return (
      <AuthFrame wide title="Your sample restaurant is ready" note="Open a second browser window and sign in as someone else to watch orders move between screens.">
        <Stack mt="lg">
          <Text size="sm" fw={600}>Practice staff. They all use the password you just chose.</Text>
          <ul className="people">{PRACTICE.filter((u) => u !== done.user.username).map((u) => <li key={u}><span>{ROLE_NAMES[PRACTICE_ROLE[u] || u]}</span><code>{u}</code></li>)}</ul>
          <Button size="md" color="gold.5" c="blue.9" onClick={() => start(done)}>Open the dashboard</Button>
        </Stack>
      </AuthFrame>
    );
  }
  if (step === 1) {
    return (
      <AuthFrame {...frame} title="Welcome to H-smart Serve" note="Two minutes and you can take your first order.">
        <form onSubmit={(e) => { e.preventDefault(); check.mutate(); }}>
          <Stack>
            {check.isError && <Alert color="red" role="alert">{messageOf(check.error)}</Alert>}
            {state.data?.sample && (
              <fieldset className="starts"><legend>How would you like to start?</legend>
                <Start value={kind} name="own" icon={Store} title="Set up my restaurant" onPick={setKind}>Start clean and add your own menu, tables and staff.</Start>
                <Start value={kind} name="sample" icon={ChefHat} title="Try a sample restaurant" onPick={setKind}>Menu, tables, staff and a week of example bills, for practice only.</Start>
              </fieldset>
            )}
            <TextInput size="md" label="Setup code" {...bind('setupToken')} required autoComplete="off" autoFocus />
            <div className="code-help">The code proves this is your server. Copy it from the window where the app is running:<code>First run: … (setup code: <b>your code</b>)</code></div>
            {next('Continue', { loading: check.isPending })}
          </Stack>
        </form>
      </AuthFrame>
    );
  }
  if (step === 2 && !sample) {
    return (
      <AuthFrame {...frame} title="Your restaurant" note="These details print on every bill. You can change them later in Settings.">
        <form key="restaurant" onSubmit={(e) => { e.preventDefault(); if (!badPhone && !badGstin) setStep(3); }}>
          <Stack>
            <TextInput size="md" label="Restaurant name" placeholder="Spice Garden" {...bind('restaurantName')} required autoFocus />
            <SimpleGrid cols={{ base: 1, xs: 2 }}>
              <TextInput size="md" label="Branch name" placeholder="Main branch" {...bind('branchName')} />
              <TextInput size="md" label="Phone" placeholder="98200 11221" {...bind('phone')} inputMode="tel" error={badPhone && 'Enter a valid phone number'} />
              <TextInput size="md" label="GSTIN" placeholder="Empty if none" {...bind('gstin')} maxLength={15} error={badGstin && f.gstin.length > 14 && 'Check the 15 characters'} />
              <NumberInput size="md" label="Usual GST rate" suffix="%" min={0} max={100} value={f.taxRate} onChange={(v) => setF({ ...f, taxRate: v })} required />
            </SimpleGrid>
            <Switch label="Menu prices already include GST" checked={f.pricesIncludeTax} onChange={(e) => setF({ ...f, pricesIncludeTax: e.currentTarget.checked })} />
            {next('Continue', { disabled: badPhone || badGstin })}
          </Stack>
        </form>
      </AuthFrame>
    );
  }
  const submit = (e) => {
    e.preventDefault();
    const { setupToken, name, username } = f;
    send.mutate(sample ? { url: '/auth/setup/sample', data: { setupToken, name, username, password: pw.a } } : { url: '/auth/setup', data: { ...f, password: pw.a } });
  };
  return (
    <AuthFrame {...frame} title="Your sign-in" note={sample ? 'You will be the owner of the sample restaurant, with access to every screen.' : 'You will be the owner, with access to every screen. Add your staff afterwards.'}>
      <form key="account" onSubmit={submit}>
        <Stack>
          {send.isError && <Alert color="red" role="alert">{messageOf(send.error)}</Alert>}
          <SimpleGrid cols={{ base: 1, xs: 2 }}>
            <TextInput size="md" label="Your name" placeholder="Asha Rao" {...bind('name')} autoComplete="name" required autoFocus />
            <TextInput size="md" label="Username" placeholder="asha" {...bind('username')} autoComplete="username" autoCapitalize="none" required error={badUser && f.username.length > 2 && 'Letters, numbers, dots or dashes'} />
          </SimpleGrid>
          {!sample && <TextInput size="md" type="email" label="Email" placeholder="you@example.com" {...bind('email')} autoComplete="email" required />}
          <PasswordPair size="md" value={pw} onChange={setPw} label="Password" />
          {next(sample ? 'Create the sample restaurant' : 'Create my restaurant', { loading: send.isPending, disabled: !pw.a || pw.a !== pw.b || badUser })}
          {sample && send.isPending && <Text size="sm" c="gray.7" role="status">Making a week of bills. This takes about ten seconds.</Text>}
        </Stack>
      </form>
    </AuthFrame>
  );
}
