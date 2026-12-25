import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Anchor, Button, Stack } from '@mantine/core';
import { useSend } from '../../lib/data';
import { messageOf } from '../../lib/api';
import { AuthFrame } from '../../components/ui';
import PasswordPair from '../../components/PasswordPair';

export default function Reset() {
  // The token sits after # so it is never sent to a server or saved in its logs.
  const [token] = useState(() => window.location.hash.slice(1));
  const [pw, setPw] = useState({ a: '', b: '' });
  const send = useSend({ quiet: true });
  const back = <Anchor component={Link} to="/login" size="sm" ta="center">Go to sign in</Anchor>;
  if (send.isSuccess) return <AuthFrame title="Password changed"><Stack mt="lg"><Alert color="green">You can sign in with your new password now.</Alert>{back}</Stack></AuthFrame>;
  return (
    <AuthFrame title="Choose a new password">
      <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/auth/reset-password', data: { token, password: pw.a } }); }}>
        <Stack>
          {!token && <Alert color="red">This link is incomplete. Open the full link you were given.</Alert>}
          {send.isError && <Alert color="red" role="alert">{messageOf(send.error)}</Alert>}
          <PasswordPair size="md" value={pw} onChange={setPw} />
          <Button type="submit" size="md" loading={send.isPending} disabled={!token || !pw.a || pw.a !== pw.b}>Save password</Button>
          {back}
        </Stack>
      </form>
    </AuthFrame>
  );
}
