import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Anchor, Button, Stack, TextInput } from '@mantine/core';
import { useSend } from '../../lib/data';
import { AuthFrame } from '../../components/ui';

export default function Forgot() {
  const [login, setLogin] = useState('');
  const send = useSend();
  return (
    <AuthFrame title="Forgot your password?" note="Enter your username or email address and we will help you get back in.">
      <form onSubmit={(e) => { e.preventDefault(); send.mutate({ url: '/auth/forgot-password', data: { login } }); }}>
        <Stack>
          {send.isSuccess ? <Alert color="green" role="status">{send.data.message}</Alert> : (
            <><TextInput size="md" label="Username or email" value={login} onChange={(e) => setLogin(e.currentTarget.value)} autoCapitalize="none" autoFocus required />
              <Button type="submit" size="md" loading={send.isPending}>Get help signing in</Button></>
          )}
          <Anchor component={Link} to="/login" size="sm" ta="center">Back to sign in</Anchor>
        </Stack>
      </form>
    </AuthFrame>
  );
}
