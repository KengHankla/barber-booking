'use client';

import { signIn } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { PasswordField, TextField } from '@/components/ui/TextField';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import type { FieldErrors } from '@/lib/errors';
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

const FIELD_ORDER: (keyof Values)[] = [
  'shopName',
  'slug',
  'ownerName',
  'email',
  'password',
  'timezone',
];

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
  const [values, setValues] = useState<Values>({
    shopName: '',
    slug: '',
    ownerName: '',
    email: '',
    password: '',
    timezone: DEFAULT_TIMEZONE,
  });
  const [slugEdited, setSlugEdited] = useState(false);
  const [fields, setFields] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [slugState, setSlugState] = useState<SlugState>({ kind: 'idle' });
  const [pending, startTransition] = useTransition();
  const summaryRef = useRef<HTMLDivElement>(null);

  // Debounced availability check of the slug; only the latest request may update the state.
  const slugTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const slugRequest = useRef(0);
  useEffect(() => () => clearTimeout(slugTimer.current), []);

  const scheduleSlugCheck = (raw: string) => {
    clearTimeout(slugTimer.current);
    const request = ++slugRequest.current;
    const slug = raw.trim();
    if (!slug) {
      setSlugState({ kind: 'idle' });
      return;
    }
    setSlugState({ kind: 'checking' });
    slugTimer.current = setTimeout(async () => {
      try {
        const result = await checkSlugAction(slug);
        if (request !== slugRequest.current) return;
        setSlugState(
          result.available ? { kind: 'available' } : { kind: 'error', message: result.message },
        );
      } catch {
        if (request === slugRequest.current) setSlugState({ kind: 'idle' });
      }
    }, 400);
  };

  const update = (name: keyof Values) => (value: string) => {
    const next = { ...values, [name]: value };
    if (name === 'shopName' && !slugEdited) next.slug = slugFromName(value);
    setValues(next);
    if (next.slug !== values.slug) scheduleSlugCheck(next.slug);
    if (fields[name]) setFields(({ [name]: _removed, ...rest }) => rest);
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setFormError(null);
    startTransition(async () => {
      const result = await signupAction(values);
      if (!result.ok) {
        const errors = result.error.fields ?? {};
        setFields(errors);
        setFormError(result.error.fields ? th.signup.errorSummary : result.error.message);
        const first = FIELD_ORDER.find((f) => errors[f]);
        if (first) document.getElementById(first)?.focus();
        else summaryRef.current?.focus();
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
      } else {
        router.replace('/login');
      }
    });
  };

  const slugError = fields.slug ?? (slugState.kind === 'error' ? slugState.message : undefined);
  const errorList = FIELD_ORDER.filter((f) => fields[f]);

  return (
    <form className={styles.form} onSubmit={onSubmit} noValidate aria-busy={pending}>
      {formError && (
        <div ref={summaryRef} tabIndex={-1} role="alert" className={ui.danger}>
          {formError}
          {errorList.length > 0 && (
            <ul>
              {errorList.map((f) => (
                <li key={f}>
                  <a href={`#${f}`}>{fields[f]}</a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <TextField
        id="shopName"
        label={th.signup.shopName}
        required
        autoComplete="organization"
        maxLength={100}
        value={values.shopName}
        onChange={(e) => update('shopName')(e.target.value)}
        error={fields.shopName}
      />
      <TextField
        id="slug"
        label={th.signup.slug}
        required
        prefix="/"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        inputMode="url"
        maxLength={SLUG_MAX_LENGTH}
        value={values.slug}
        onChange={(e) => {
          setSlugEdited(true);
          update('slug')(e.target.value.toLowerCase());
        }}
        help={th.signup.slugHelp('/suaijai')}
        error={slugError}
        status={
          slugState.kind === 'available'
            ? `✓ ${th.signup.slugAvailable}`
            : slugState.kind === 'checking'
              ? th.signup.slugChecking
              : undefined
        }
      />
      <TextField
        id="ownerName"
        label={th.signup.ownerName}
        required
        autoComplete="name"
        maxLength={100}
        value={values.ownerName}
        onChange={(e) => update('ownerName')(e.target.value)}
        help={th.signup.ownerNameHelp}
        error={fields.ownerName}
      />
      <TextField
        id="email"
        type="email"
        label={th.signup.email}
        required
        autoComplete="email"
        inputMode="email"
        value={values.email}
        onChange={(e) => update('email')(e.target.value)}
        error={fields.email}
      />
      <PasswordField
        id="password"
        label={th.signup.password}
        required
        autoComplete="new-password"
        minLength={PASSWORD_MIN_LENGTH}
        maxLength={PASSWORD_MAX_LENGTH}
        value={values.password}
        onChange={(e) => update('password')(e.target.value)}
        help={th.signup.passwordHelp(PASSWORD_MIN_LENGTH)}
        error={fields.password}
      />
      <div className={ui.field}>
        <label htmlFor="timezone" className={ui.label}>
          {th.signup.timezone}
          <span className={ui.required}>{th.common.required}</span>
        </label>
        <select
          id="timezone"
          name="timezone"
          className={styles.select}
          required
          aria-required
          aria-invalid={fields.timezone ? true : undefined}
          aria-describedby={fields.timezone ? 'timezone-help timezone-error' : 'timezone-help'}
          value={values.timezone}
          onChange={(e) => update('timezone')(e.target.value)}
        >
          {timezones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
        <span id="timezone-help" className={ui.help}>
          {th.signup.timezoneHelp}
        </span>
        {fields.timezone && (
          <span id="timezone-error" className={ui.error}>
            <span aria-hidden="true">!</span>
            {fields.timezone}
          </span>
        )}
      </div>

      <button type="submit" className={ui.primary} aria-disabled={pending}>
        {pending ? th.signup.submitting : th.signup.submit}
      </button>
    </form>
  );
}
