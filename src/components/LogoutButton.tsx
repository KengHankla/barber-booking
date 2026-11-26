'use client';

import { signOut } from 'next-auth/react';
import { useState } from 'react';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';

/** Clears the session cookie, then shows /login with "ออกจากระบบแล้ว" (screens.md A2). */
export function LogoutButton() {
  const [pending, setPending] = useState(false);
  return (
    <button
      type="button"
      className={ui.secondary}
      aria-disabled={pending}
      onClick={async () => {
        if (pending) return;
        setPending(true);
        await signOut({ callbackUrl: '/login?loggedOut=1' });
      }}
    >
      {pending ? th.app.loggingOut : th.app.logout}
    </button>
  );
}
