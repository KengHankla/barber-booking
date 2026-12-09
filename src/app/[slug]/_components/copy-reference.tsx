'use client';

import { useState } from 'react';
import { th } from '@/i18n/th';

export function CopyReference({ reference }: { reference: string }) {
  const [message, setMessage] = useState('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(reference);
      setMessage(th.publicBooking.referenceCopied);
    } catch {
      setMessage(th.publicBooking.referenceCopyError);
    }
  }
  return (
    <>
      <button type="button" onClick={copy}>
        {th.publicBooking.copyReference}
      </button>
      <span role="status">{message}</span>
    </>
  );
}
