'use client';

import { Button } from 'antd';
import { signOut } from 'next-auth/react';
import { useState } from 'react';
import { th } from '@/i18n/th';

/** Clears the session cookie, then shows /login with "ออกจากระบบแล้ว" (screens.md A2). */
export function LogoutButton({ block = false }: { block?: boolean }) {
  const [pending, setPending] = useState(false);
  return (
    <Button
      block={block}
      // `loading` ignores further clicks but keeps the button focusable (no `disabled`).
      loading={pending}
      onClick={async () => {
        if (pending) return;
        setPending(true);
        await signOut({ callbackUrl: '/login?loggedOut=1' });
      }}
    >
      {pending ? th.app.loggingOut : th.app.logout}
    </Button>
  );
}
