'use client';

import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { PasswordField, TextField } from '@/components/ui/TextField';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import styles from '@/app/(auth)/auth.module.css';

const RATE_LIMITED = 'RATE_LIMITED';

/** Same-origin path only (mirrors server/auth/route.ts safeCallbackPath). */
function safePath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return '/app';
  }
  return value;
}

function formatWait(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function retryAfterFrom(url: string | null | undefined): number | null {
  if (!url) return null;
  try {
    const value = Number(new URL(url, window.location.origin).searchParams.get('retryAfter'));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function LoginForm(props: {
  callbackUrl: string | null;
  loggedOut: boolean;
  initialError: string | null;
  initialRetryAfter: number | null;
}) {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<'invalid' | 'rate_limited' | null>(
    props.initialError === RATE_LIMITED ? 'rate_limited' : props.initialError ? 'invalid' : null,
  );
  const [lockedFor, setLockedFor] = useState<number | null>(props.initialRetryAfter);
  const [pending, startTransition] = useTransition();
  const alertRef = useRef<HTMLDivElement>(null);

  // Countdown while rate limited; the button is disabled until it reaches 0.
  const locked = lockedFor !== null && lockedFor > 0;
  useEffect(() => {
    if (!locked) return;
    const timer = setInterval(() => {
      setLockedFor((s) => (s === null || s <= 1 ? null : s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [locked]);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending || locked) return;
    startTransition(async () => {
      const result = await signIn('credentials', { email, password, redirect: false });
      if (result?.ok && !result.error) {
        router.replace(safePath(props.callbackUrl));
        router.refresh();
        return;
      }
      if (result?.status === 429 || result?.error === RATE_LIMITED) {
        setError('rate_limited');
        setLockedFor(retryAfterFrom(result?.url) ?? 60);
      } else {
        setError('invalid');
      }
      setPassword('');
      alertRef.current?.focus();
    });
  };

  let message: string | null = null;
  if (error === 'rate_limited') {
    message = locked ? th.login.rateLimited(formatWait(lockedFor)) : th.errors.RATE_LIMITED;
  } else if (error === 'invalid') {
    message = th.login.invalid;
  }

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-busy={pending}>
      {props.loggedOut && !error && (
        <div role="status" className={ui.info}>
          {th.login.loggedOut}
        </div>
      )}
      {message && (
        <div
          ref={alertRef}
          tabIndex={-1}
          role="alert"
          className={error === 'rate_limited' ? ui.warning : ui.danger}
        >
          {message}
        </div>
      )}
      <TextField
        id="email"
        type="email"
        label={th.login.email}
        required
        autoComplete="username"
        inputMode="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <PasswordField
        id="password"
        label={th.login.password}
        required
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <button
        type="submit"
        className={ui.primary}
        aria-disabled={pending || locked}
        disabled={locked}
      >
        {pending ? th.login.submitting : th.login.submit}
      </button>
    </form>
  );
}
