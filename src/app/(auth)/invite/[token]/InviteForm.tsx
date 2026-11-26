'use client';

import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useRef, useState, useTransition, type FormEvent } from 'react';
import { PasswordField, TextField } from '@/components/ui/TextField';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import type { FieldErrors } from '@/lib/errors';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from '@/server/modules/tenants/schema';
import styles from '@/app/(auth)/auth.module.css';
import { acceptInvitationAction } from './actions';

export function InviteForm(props: { token: string; email: string; mode: 'create' | 'accept' }) {
  const router = useRouter();
  const [name, setName] = useState('');
  const [password, setPassword] = useState('');
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const alertRef = useRef<HTMLDivElement>(null);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await acceptInvitationAction(
        props.token,
        props.mode === 'create' ? { name, password } : {},
      );
      if (!result.ok) {
        setFields(result.error.fields ?? {});
        setError(result.error.message);
        const first = (['name', 'password'] as const).find((f) => result.error.fields?.[f]);
        if (first) document.getElementById(first)?.focus();
        else alertRef.current?.focus();
        return;
      }
      if (result.data.newAccount) {
        await signIn('credentials', { email: props.email, password, redirect: false });
      }
      router.replace(`/app/${result.data.tenantSlug}`);
      router.refresh();
    });
  };

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-busy={pending}>
      {error && (
        <div ref={alertRef} tabIndex={-1} role="alert" className={ui.danger}>
          {error}
        </div>
      )}
      {props.mode === 'create' && (
        <>
          <TextField
            id="name"
            label={th.invite.name}
            required
            autoComplete="name"
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fields.name}
          />
          <PasswordField
            id="password"
            label={th.invite.password}
            required
            autoComplete="new-password"
            minLength={PASSWORD_MIN_LENGTH}
            maxLength={PASSWORD_MAX_LENGTH}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            help={th.signup.passwordHelp(PASSWORD_MIN_LENGTH)}
            error={fields.password}
          />
        </>
      )}
      <button type="submit" className={ui.primary} aria-disabled={pending}>
        {pending
          ? th.invite.submitting
          : props.mode === 'create'
            ? th.invite.submit
            : th.invite.acceptAsUser}
      </button>
    </form>
  );
}
