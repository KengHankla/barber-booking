'use client';

import { useState, type FormEvent } from 'react';
import { TextField } from '@/components/ui/TextField';
import { NoticeArea, useActionRunner } from '@/components/ui/useActionRunner';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { formatLocalDate, type LocalDate } from '@/lib/time';
import { TIME_OFF_REASON_MAX_LENGTH } from '@/server/modules/schedule/schema';
import type { StaffOption, TimeOffEntry } from '@/server/modules/schedule/service';
import styles from '@/app/app/manage.module.css';
import { createTimeOffAction, deleteTimeOffAction } from './actions';

const t = th.timeOff;

type FieldName = 'startDate' | 'endDate' | 'staffId' | 'reason';
type Fields = Partial<Record<FieldName, string>>;
const FIELD_ORDER: FieldName[] = ['startDate', 'endDate', 'staffId', 'reason'];

export function TimeOffPanel(props: {
  slug: string;
  today: LocalDate;
  entries: TimeOffEntry[];
  staff: StaffOption[];
}) {
  const { pending, notice, setNotice, run } = useActionRunner();
  const [startDate, setStartDate] = useState(props.today);
  const [endDate, setEndDate] = useState(props.today);
  const [scope, setScope] = useState<'shop' | 'staff'>('shop');
  const [staffId, setStaffId] = useState(props.staff[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [fields, setFields] = useState<Fields>({});

  const onAdd = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFields({});
    run(
      () =>
        createTimeOffAction(props.slug, {
          staffId: scope === 'shop' ? null : staffId,
          startDate,
          endDate,
          reason,
        }),
      () => {
        setReason('');
        setNotice({ kind: 'success', text: t.added });
      },
      (failure) => {
        const errors: Fields = {};
        for (const name of FIELD_ORDER) errors[name] = failure.error.fields?.[name];
        setFields(errors);
        const first = FIELD_ORDER.find((name) => errors[name]);
        if (first) {
          setNotice({ kind: 'error', text: t.errorSummary });
          document.getElementById(`time-off-${first}`)?.focus();
        }
      },
    );
  };

  const onDelete = (entry: TimeOffEntry) => {
    if (!window.confirm(t.removeConfirm)) return;
    run(
      () => deleteTimeOffAction(props.slug, { timeOffId: entry.id }),
      () => setNotice({ kind: 'success', text: t.removed }),
    );
  };

  const label = (entry: TimeOffEntry) =>
    t.range(formatLocalDate(entry.startDate), formatLocalDate(entry.endDate));

  return (
    <div className={styles.stack} aria-busy={pending}>
      <div>
        <h1 className={styles.title}>{t.title}</h1>
        <p className={styles.meta}>{t.intro}</p>
      </div>

      <NoticeArea notice={notice} />

      <section aria-labelledby="time-off-list-heading" className={styles.section}>
        <h2 id="time-off-list-heading" className={styles.heading}>
          {t.listHeading}
        </h2>
        {props.entries.length === 0 ? (
          <p className={styles.meta}>{t.empty}</p>
        ) : (
          <ul className={styles.list}>
            {props.entries.map((entry) => (
              <li key={entry.id} className={styles.row}>
                <div className={styles.who}>
                  <span className={styles.name}>{label(entry)}</span>
                  <span className={styles.meta}>
                    {entry.staffId === null ? t.wholeShop : entry.staffName}
                    {entry.reason && ` · ${entry.reason}`}
                  </span>
                </div>
                <button
                  type="button"
                  className={ui.secondary}
                  disabled={pending}
                  onClick={() => onDelete(entry)}
                >
                  {t.remove}
                  <span className={styles.srOnly}> {label(entry)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="time-off-add-heading" className={styles.section}>
        <h2 id="time-off-add-heading" className={styles.heading}>
          {t.addHeading}
        </h2>
        <form className={styles.form} onSubmit={onAdd} noValidate>
          <TextField
            id="time-off-startDate"
            type="date"
            label={t.startDate}
            required
            value={startDate}
            error={fields.startDate}
            onChange={(e) => {
              const next = e.target.value;
              setStartDate(next);
              // Keep a single-day entry the default: move the end along when it was before.
              if (endDate < next) setEndDate(next);
            }}
          />
          <TextField
            id="time-off-endDate"
            type="date"
            label={t.endDate}
            required
            min={startDate}
            help={t.endDateHelp}
            value={endDate}
            error={fields.endDate}
            onChange={(e) => setEndDate(e.target.value)}
          />
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t.appliesTo}</legend>
            <div className={styles.choices}>
              <label className={styles.choice}>
                <input
                  type="radio"
                  name="scope"
                  checked={scope === 'shop'}
                  onChange={() => setScope('shop')}
                />
                {t.wholeShop}
              </label>
              <label className={styles.choice}>
                <input
                  type="radio"
                  name="scope"
                  checked={scope === 'staff'}
                  disabled={props.staff.length === 0}
                  onChange={() => setScope('staff')}
                />
                {t.oneStaff}
              </label>
            </div>
          </fieldset>
          {scope === 'staff' && (
            <div className={ui.field}>
              <label htmlFor="time-off-staffId" className={ui.label}>
                {t.staff}
              </label>
              <select
                id="time-off-staffId"
                className={styles.select}
                value={staffId}
                aria-invalid={fields.staffId ? true : undefined}
                aria-describedby={fields.staffId ? 'time-off-staffId-error' : undefined}
                onChange={(e) => setStaffId(e.target.value)}
              >
                {props.staff.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.displayName}
                  </option>
                ))}
              </select>
              {fields.staffId && (
                <span id="time-off-staffId-error" className={ui.error}>
                  <span aria-hidden="true">!</span>
                  {fields.staffId}
                </span>
              )}
            </div>
          )}
          <TextField
            id="time-off-reason"
            label={t.reason}
            maxLength={TIME_OFF_REASON_MAX_LENGTH}
            autoComplete="off"
            help={t.reasonHelp}
            value={reason}
            error={fields.reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div>
            <button type="submit" className={ui.primary} aria-disabled={pending}>
              {pending ? t.adding : t.add}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
