'use client';

import { Button, Form, Input } from 'antd';
import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ActionNoticeArea, requiredMark } from '@/components/admin/form-kit';
import { toFormFailure, type ActionNotice } from '@/components/admin/action-errors';
import { th } from '@/i18n/th';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/server/modules/tenants/schema';
import styles from '@/app/(auth)/auth.module.css';
import { acceptInvitationAction } from './actions';

export function InviteForm(props: { token: string; email: string; mode: 'create' | 'accept' }) {
  const router = useRouter();
  const [form] = Form.useForm<{ name: string; password: string }>();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<ActionNotice>(null);
  const onFinish = (values: { name: string; password: string }) => {
    if (pending) return;
    setNotice(null);
    startTransition(async () => {
      const result = await acceptInvitationAction(
        props.token,
        props.mode === 'create' ? values : {},
      );
      if (!result.ok) {
        const failure = toFormFailure(
          result.error,
          ['name', 'password'] as const,
          th.signup.errorSummary,
        );
        form.setFields(failure.fields);
        setNotice(failure.notice);
        if (failure.firstField) form.focusField(failure.firstField);
        return;
      }
      if (result.data.newAccount)
        await signIn('credentials', {
          email: props.email,
          password: values.password,
          redirect: false,
        });
      router.replace(`/app/${result.data.tenantSlug}`);
      router.refresh();
    });
  };
  return (
    <div aria-busy={pending}>
      <ActionNoticeArea notice={notice} />
      <Form
        form={form}
        name="invite"
        layout="vertical"
        requiredMark={requiredMark}
        onFinish={onFinish}
        className={styles.form}
      >
        {props.mode === 'create' && (
          <>
            <Form.Item name="name" label={th.invite.name} required rules={[{ required: true }]}>
              <Input autoComplete="name" maxLength={100} />
            </Form.Item>
            <Form.Item
              name="password"
              label={th.invite.password}
              required
              rules={[
                { required: true },
                { min: PASSWORD_MIN_LENGTH },
                { max: PASSWORD_MAX_LENGTH },
              ]}
              extra={th.signup.passwordHelp(PASSWORD_MIN_LENGTH)}
            >
              <Input.Password autoComplete="new-password" maxLength={PASSWORD_MAX_LENGTH} />
            </Form.Item>
          </>
        )}
        <Button type="primary" htmlType="submit" loading={pending}>
          {pending
            ? th.invite.submitting
            : props.mode === 'create'
              ? th.invite.submit
              : th.invite.acceptAsUser}
        </Button>
      </Form>
    </div>
  );
}
