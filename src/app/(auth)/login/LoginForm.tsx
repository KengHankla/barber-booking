'use client';

import { Alert, Button, Form, Input, Typography } from 'antd';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { th } from '@/i18n/th';
import styles from '@/app/(auth)/auth.module.css';

const RATE_LIMITED = 'RATE_LIMITED';
interface Values {
  email: string;
  password: string;
}

/** Same-origin path only (mirrors server/auth/route.ts safeCallbackPath). */
function safePath(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\'))
    return '/app';
  return value;
}
function formatWait(seconds: number): string {
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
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
  const [form] = Form.useForm<Values>();
  const [error, setError] = useState<'invalid' | 'rate_limited' | null>(
    props.initialError === RATE_LIMITED ? 'rate_limited' : props.initialError ? 'invalid' : null,
  );
  const [lockedFor, setLockedFor] = useState<number | null>(props.initialRetryAfter);
  const [pending, startTransition] = useTransition();
  const locked = lockedFor !== null && lockedFor > 0;
  // Countdown while rate limited; the button is disabled until it reaches 0.
  useEffect(() => {
    if (!locked) return;
    const timer = setInterval(
      () => setLockedFor((s) => (s === null || s <= 1 ? null : s - 1)),
      1000,
    );
    return () => clearInterval(timer);
  }, [locked]);
  const onFinish = (values: Values) => {
    if (pending || locked) return;
    setError(null);
    startTransition(async () => {
      const result = await signIn('credentials', { ...values, redirect: false });
      if (result?.ok && !result.error) {
        router.replace(safePath(props.callbackUrl));
        router.refresh();
        return;
      }
      if (result?.status === 429 || result?.error === RATE_LIMITED) {
        setError('rate_limited');
        setLockedFor(retryAfterFrom(result?.url) ?? 60);
      } else setError('invalid');
      form.setFieldValue('password', '');
      form.focusField('email');
    });
  };
  const message =
    error === 'rate_limited'
      ? locked
        ? th.login.rateLimited(formatWait(lockedFor!))
        : th.errors.RATE_LIMITED
      : error === 'invalid'
        ? th.login.invalid
        : null;
  return (
    <Form
      form={form}
      name="login"
      layout="vertical"
      requiredMark={false}
      onFinish={onFinish}
      className={styles.form}
      aria-busy={pending}
    >
      {props.loggedOut && !error && (
        <Typography.Paragraph role="status">{th.login.loggedOut}</Typography.Paragraph>
      )}
      {message && (
        <Alert
          role="alert"
          type={error === 'rate_limited' ? 'warning' : 'error'}
          showIcon
          title={message}
        />
      )}
      <Form.Item name="email" label={th.login.email} rules={[{ required: true }]}>
        <Input type="email" autoComplete="username" inputMode="email" />
      </Form.Item>
      <Form.Item name="password" label={th.login.password} rules={[{ required: true }]}>
        <Input.Password autoComplete="current-password" />
      </Form.Item>
      <Button type="primary" htmlType="submit" loading={pending} disabled={locked}>
        {pending
          ? th.login.submitting
          : locked
            ? th.login.rateLimited(formatWait(lockedFor!))
            : th.login.submit}
      </Button>
    </Form>
  );
}
