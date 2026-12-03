'use client';

import { Button, Form, Input, Select } from 'antd';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';
import { ActionNoticeArea, requiredMark } from '@/components/admin/form-kit';
import { toFormFailure, type ActionNotice } from '@/components/admin/action-errors';
import { th } from '@/i18n/th';
import {
  DEFAULT_TIMEZONE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  SLUG_MAX_LENGTH,
  type SignupInput,
} from '@/server/modules/tenants/schema';
import styles from '@/app/(auth)/auth.module.css';
import { checkSlugAction, signupAction } from './actions';

type Values = Required<SignupInput>;
type SlugState = { kind: 'idle' | 'checking' | 'available' } | { kind: 'error'; message: string };
const FIELDS = ['shopName', 'slug', 'ownerName', 'email', 'password', 'timezone'] as const;
/** ASCII-only slug suggestion from the shop name (Thai names give nothing; user types it). */
function slugFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, SLUG_MAX_LENGTH)
    .replace(/-+$/, '');
}

export function SignupForm({ timezones }: { timezones: string[] }) {
  const router = useRouter();
  const [form] = Form.useForm<Values>();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<ActionNotice>(null);
  const [slugState, setSlugState] = useState<SlugState>({ kind: 'idle' });
  const [slugEdited, setSlugEdited] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const request = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);
  // Debounced availability check of the slug; only the latest request may update the state.
  const checkSlug = (raw: string) => {
    clearTimeout(timer.current);
    const current = ++request.current;
    const slug = raw.trim();
    if (!slug) {
      setSlugState({ kind: 'idle' });
      return;
    }
    setSlugState({ kind: 'checking' });
    timer.current = setTimeout(async () => {
      try {
        const result = await checkSlugAction(slug);
        if (current === request.current)
          setSlugState(
            result.available ? { kind: 'available' } : { kind: 'error', message: result.message },
          );
      } catch {
        if (current === request.current) setSlugState({ kind: 'idle' });
      }
    }, 400);
  };
  const onFinish = (values: Values) => {
    if (pending) return;
    setNotice(null);
    startTransition(async () => {
      const result = await signupAction(values);
      if (!result.ok) {
        const failure = toFormFailure(result.error, FIELDS, th.signup.errorSummary);
        form.setFields(failure.fields);
        setNotice(failure.notice);
        if (failure.firstField) form.focusField(failure.firstField);
        return;
      }
      const login = await signIn('credentials', {
        email: values.email,
        password: values.password,
        redirect: false,
      });
      if (login?.ok && !login.error) {
        router.replace(`/app/${result.data.slug}?welcome=1`);
        router.refresh();
      } else router.replace('/login');
    });
  };
  const slugStatus =
    slugState.kind === 'available'
      ? `✓ ${th.signup.slugAvailable}`
      : slugState.kind === 'checking'
        ? th.signup.slugChecking
        : undefined;
  return (
    <div aria-busy={pending}>
      <ActionNoticeArea notice={notice} />
      <Form<Values>
        form={form}
        name="signup"
        layout="vertical"
        requiredMark={requiredMark}
        initialValues={{
          shopName: '',
          slug: '',
          ownerName: '',
          email: '',
          password: '',
          timezone: DEFAULT_TIMEZONE,
        }}
        onFinish={onFinish}
        className={styles.form}
      >
        <Form.Item name="shopName" label={th.signup.shopName} required rules={[{ required: true }]}>
          <Input
            autoComplete="organization"
            maxLength={100}
            onChange={(e) => {
              if (!slugEdited) {
                const slug = slugFromName(e.target.value);
                form.setFieldValue('slug', slug);
                checkSlug(slug);
              }
            }}
          />
        </Form.Item>
        <Form.Item
          name="slug"
          label={th.signup.slug}
          required
          rules={[{ required: true }]}
          extra={
            <>
              {th.signup.slugHelp('/suaijai')} {slugStatus}
            </>
          }
          validateStatus={slugState.kind === 'error' ? 'error' : undefined}
          help={slugState.kind === 'error' ? slugState.message : undefined}
        >
          <Input
            addonBefore="/"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="url"
            maxLength={SLUG_MAX_LENGTH}
            onChange={(e) => {
              setSlugEdited(true);
              const value = e.target.value.toLowerCase();
              form.setFieldValue('slug', value);
              checkSlug(value);
            }}
          />
        </Form.Item>
        <Form.Item
          name="ownerName"
          label={th.signup.ownerName}
          required
          rules={[{ required: true }]}
          extra={th.signup.ownerNameHelp}
        >
          <Input autoComplete="name" maxLength={100} />
        </Form.Item>
        <Form.Item name="email" label={th.signup.email} required rules={[{ required: true }]}>
          <Input type="email" autoComplete="email" inputMode="email" />
        </Form.Item>
        <Form.Item
          name="password"
          label={th.signup.password}
          required
          rules={[{ required: true }, { min: PASSWORD_MIN_LENGTH }, { max: PASSWORD_MAX_LENGTH }]}
          extra={th.signup.passwordHelp(PASSWORD_MIN_LENGTH)}
        >
          <Input.Password autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} />
        </Form.Item>
        <Form.Item
          name="timezone"
          label={th.signup.timezone}
          required
          rules={[{ required: true }]}
          extra={th.signup.timezoneHelp}
        >
          <Select options={timezones.map((zone) => ({ value: zone, label: zone }))} showSearch />
        </Form.Item>
        <Button type="primary" htmlType="submit" loading={pending}>
          {pending ? th.signup.submitting : th.signup.submit}
        </Button>
      </Form>
    </div>
  );
}
