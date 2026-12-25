import { useState } from 'react';
import { Anchor, Button, PasswordInput, Stack } from '@mantine/core';
import { useAuth } from '../../lib/session';
import { useSend } from '../../lib/data';
import { AuthFrame } from '../../components/ui';
import PasswordPair from '../../components/PasswordPair';

export default function NewPassword() {
  const { user, update, logout } = useAuth();
  const [current, setCurrent] = useState('');
  const [pw, setPw] = useState({ a: '', b: '' });
  const save = useSend({ success: 'Password saved', onSuccess: () => update({ ...user, mustChangePassword: false }) });
  return (
    <AuthFrame title={`Welcome, ${user.name.split(' ')[0]}`} note="Choose your own password before you start.">
      <form onSubmit={(e) => { e.preventDefault(); save.mutate({ url: '/auth/password', method: 'put', data: { currentPassword: current, newPassword: pw.a } }); }}>
        <Stack>
          <PasswordInput size="md" label="Password you were given" value={current} onChange={(e) => setCurrent(e.currentTarget.value)} autoComplete="current-password" required autoFocus />
          <PasswordPair size="md" value={pw} onChange={setPw} />
          <Button type="submit" size="md" loading={save.isPending} disabled={!pw.a || pw.a !== pw.b}>Save and continue</Button>
          <Anchor component="button" type="button" size="sm" ta="center" onClick={logout}>Sign out</Anchor>
        </Stack>
      </form>
    </AuthFrame>
  );
}
