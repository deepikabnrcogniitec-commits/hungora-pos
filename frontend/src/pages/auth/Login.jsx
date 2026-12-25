import { useState } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { Alert, Anchor, Button, PasswordInput, Stack, TextInput } from '@mantine/core';
import { useAuth } from '../../lib/session';
import { useGet, useSend } from '../../lib/data';
import { messageOf } from '../../lib/api';
import { AuthFrame, Splash } from '../../components/ui';

export default function Login() {
  const { user, loading, start } = useAuth();
  const from = useLocation().state?.from || '/';
  const [f, setF] = useState({ username: '', password: '' });
  const setup = useGet(user ? null : '/auth/setup');
  const login = useSend({ quiet: true, onSuccess: start });
  if (loading) return <Splash />;
  if (user) return <Navigate to={from} replace />;
  if (setup.data?.needed) return <Navigate to="/setup" replace />;
  return (
    <AuthFrame title="Sign in" note="Use the username your manager gave you.">
      <form onSubmit={(e) => { e.preventDefault(); login.mutate({ url: '/auth/login', data: f }); }}>
        <Stack>
          {login.isError && <Alert color="red" role="alert">{messageOf(login.error)}</Alert>}
          <TextInput size="md" label="Username" value={f.username} onChange={(e) => setF({ ...f, username: e.currentTarget.value })} autoComplete="username" autoCapitalize="none" autoFocus required />
          <PasswordInput size="md" label="Password" value={f.password} onChange={(e) => setF({ ...f, password: e.currentTarget.value })} autoComplete="current-password" required />
          <Button type="submit" size="md" color="gold.5" c="blue.9" loading={login.isPending}>Sign in</Button>
          <Anchor component={Link} to="/forgot-password" size="sm" ta="center">Forgot your password?</Anchor>
        </Stack>
      </form>
    </AuthFrame>
  );
}
