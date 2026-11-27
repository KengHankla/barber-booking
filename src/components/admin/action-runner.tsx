'use client';

import { Alert } from 'antd';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { ActionResult } from '@/lib/errors';

export type Notice = { kind: 'success' | 'error'; text: string; details?: string[] } | null;
export type ActionFailure = Extract<ActionResult<unknown>, { ok: false }>;

/**
 * Runs a tenantAction from a client panel: one request at a time, success/error notice, and a
 * router refresh so server-rendered data reloads. Field errors are handed to `onFail`.
 */
export function useActionRunner() {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<Notice>(null);
  const run = <T,>(
    call: () => Promise<ActionResult<T>>,
    onOk: (data: T) => void,
    onFail?: (failure: Extract<ActionResult<T>, { ok: false }>) => void,
  ) => {
    if (pending) return;
    setNotice(null);
    startTransition(async () => {
      const result = await call();
      if (result.ok) {
        onOk(result.data);
        router.refresh();
      } else {
        setNotice({ kind: 'error', text: result.error.message });
        onFail?.(result);
      }
    });
  };
  return { pending, notice, setNotice, run };
}

/** Live region for the notice of a panel (polite; errors use role=alert). */
export function NoticeArea({ notice }: { notice: Notice }) {
  return (
    <div aria-live="polite">
      {notice && (
        <Alert
          role={notice.kind === 'error' ? 'alert' : 'status'}
          type={notice.kind}
          showIcon
          title={notice.text}
          description={
            notice.details?.length ? (
              <ul>
                {notice.details.map((detail) => (
                  <li key={detail}>{detail}</li>
                ))}
              </ul>
            ) : undefined
          }
        />
      )}
    </div>
  );
}
