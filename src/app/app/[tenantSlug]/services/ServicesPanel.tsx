'use client';

import { useState, type FormEvent } from 'react';
import { TextField } from '@/components/ui/TextField';
import { NoticeArea, useActionRunner } from '@/components/ui/useActionRunner';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { formatMoney, minorToInput } from '@/lib/money';
import { SERVICE_NAME_MAX_LENGTH } from '@/server/modules/catalog/schema';
import type { ServiceRow } from '@/server/modules/catalog/service';
import styles from '@/app/app/manage.module.css';
import { createServiceAction, setServiceActiveAction, updateServiceAction } from './actions';

const t = th.services;

type FieldName = 'name' | 'durationMinutes' | 'price' | 'deposit';
type Fields = Partial<Record<FieldName, string>>;
const FIELD_ORDER: FieldName[] = ['name', 'durationMinutes', 'price', 'deposit'];

interface FormState {
  name: string;
  durationMinutes: string;
  price: string;
  deposit: string;
  active: boolean;
}

const EMPTY_FORM: FormState = {
  name: '',
  durationMinutes: '',
  price: '',
  deposit: '',
  active: true,
};

const toForm = (s: ServiceRow): FormState => ({
  name: s.name,
  durationMinutes: String(s.durationMinutes),
  price: minorToInput(s.priceMinor),
  deposit: s.depositMinor === 0 ? '' : minorToInput(s.depositMinor),
  active: s.active,
});

export function ServicesPanel(props: { slug: string; currency: string; services: ServiceRow[] }) {
  const { pending, notice, setNotice, run } = useActionRunner();
  const [editing, setEditing] = useState<ServiceRow | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [fields, setFields] = useState<Fields>({});

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) =>
    setForm((f) => ({ ...f, [key]: value }));

  const startEdit = (service: ServiceRow) => {
    setEditing(service);
    setForm(toForm(service));
    setFields({});
    setNotice(null);
    document.getElementById('service-name')?.focus();
  };

  const resetForm = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setFields({});
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (editing?.active && !form.active && !window.confirm(t.closeConfirm)) return;
    setFields({});
    const input = { ...form };
    run(
      () =>
        editing
          ? updateServiceAction(props.slug, { ...input, serviceId: editing.id })
          : createServiceAction(props.slug, input),
      () => {
        resetForm();
        setNotice({ kind: 'success', text: t.saved });
      },
      (failure) => {
        const errors: Fields = {};
        for (const name of FIELD_ORDER) errors[name] = failure.error.fields?.[name];
        setFields(errors);
        const first = FIELD_ORDER.find((name) => errors[name]);
        if (first) {
          setNotice({ kind: 'error', text: t.errorSummary });
          document.getElementById(`service-${first}`)?.focus();
        }
      },
    );
  };

  const onToggle = (service: ServiceRow) => {
    const active = !service.active;
    if (!active && !window.confirm(t.closeConfirm)) return;
    run(
      () => setServiceActiveAction(props.slug, { serviceId: service.id, active }),
      () => setNotice({ kind: 'success', text: active ? t.opened : t.closed }),
    );
  };

  return (
    <div className={styles.stack} aria-busy={pending}>
      <h1 className={styles.title}>{t.title}</h1>

      <NoticeArea notice={notice} />

      <section aria-label={t.title} className={styles.section}>
        {props.services.length === 0 ? (
          <p className={styles.meta}>{t.empty}</p>
        ) : (
          <ul className={styles.list}>
            {props.services.map((s) => (
              <li key={s.id} className={`${styles.row} ${s.active ? '' : styles.inactive}`}>
                <div className={styles.who}>
                  <span className={styles.name}>
                    {s.name}{' '}
                    <span className={s.active ? styles.badge : styles.badgeMuted}>
                      {s.active ? t.active : t.inactive}
                    </span>
                  </span>
                  <span className={styles.meta}>
                    {t.durationValue(s.durationMinutes)} ·{' '}
                    {formatMoney(s.priceMinor, props.currency)}
                    {s.depositMinor > 0 &&
                      ` · ${t.depositValue(formatMoney(s.depositMinor, props.currency))}`}
                  </span>
                </div>
                <div className={styles.actions}>
                  <button
                    type="button"
                    className={ui.secondary}
                    disabled={pending}
                    onClick={() => startEdit(s)}
                  >
                    {t.edit}
                    <span className={styles.srOnly}> {s.name}</span>
                  </button>
                  <button
                    type="button"
                    className={ui.secondary}
                    disabled={pending}
                    onClick={() => onToggle(s)}
                  >
                    {s.active ? t.closeService : t.openService}
                    <span className={styles.srOnly}> {s.name}</span>
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="service-form-heading" className={styles.section}>
        <h2 id="service-form-heading" className={styles.heading}>
          {editing ? t.editHeading(editing.name) : t.addHeading}
        </h2>
        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <TextField
            id="service-name"
            label={t.name}
            required
            maxLength={SERVICE_NAME_MAX_LENGTH}
            autoComplete="off"
            value={form.name}
            error={fields.name}
            onChange={(e) => set('name', e.target.value)}
          />
          <TextField
            id="service-durationMinutes"
            label={t.duration}
            required
            inputMode="numeric"
            autoComplete="off"
            value={form.durationMinutes}
            error={fields.durationMinutes}
            onChange={(e) => set('durationMinutes', e.target.value)}
          />
          <TextField
            id="service-price"
            label={t.price(props.currency)}
            required
            inputMode="decimal"
            autoComplete="off"
            value={form.price}
            error={fields.price}
            onChange={(e) => set('price', e.target.value)}
          />
          <TextField
            id="service-deposit"
            label={t.deposit(props.currency)}
            inputMode="decimal"
            autoComplete="off"
            help={t.depositHelp}
            value={form.deposit}
            error={fields.deposit}
            onChange={(e) => set('deposit', e.target.value)}
          />
          <label className={styles.choice}>
            <input
              type="checkbox"
              checked={form.active}
              onChange={(e) => set('active', e.target.checked)}
            />
            {t.activeLabel}
          </label>
          <div className={styles.actions}>
            <button type="submit" className={ui.primary} aria-disabled={pending}>
              {pending ? t.submitting : t.submit}
            </button>
            {editing && (
              <button type="button" className={ui.secondary} onClick={resetForm}>
                {t.cancel}
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
