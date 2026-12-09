'use client';

import { useState, type FormEvent } from 'react';
import { Alert, App, Button, Input, Radio, Select } from 'antd';
import { NoticeArea, useActionRunner } from '@/components/admin/action-runner';
import { LocalDatePicker } from '@/components/admin/date/LocalDatePicker';
import { th } from '@/i18n/th';
import { formatInZone, formatLocalDate, type LocalDate } from '@/lib/time';
import { TIME_OFF_REASON_MAX_LENGTH } from '@/server/modules/schedule/schema';
import type { StaffOption, TimeOffConflict, TimeOffEntry } from '@/server/modules/schedule/service';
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
  const { modal } = App.useApp();
  const [startDate, setStartDate] = useState(props.today);
  const [endDate, setEndDate] = useState(props.today);
  const [scope, setScope] = useState<'shop' | 'staff'>('shop');
  const [staffId, setStaffId] = useState(props.staff[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [fields, setFields] = useState<Fields>({});
  const [warning, setWarning] = useState<{
    id: string;
    timezone: string;
    conflicts: TimeOffConflict[];
  } | null>(null);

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
      (saved) => {
        setWarning(saved.conflicts.length > 0 ? saved : null);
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
    modal.confirm({
      title: t.removeConfirm,
      okText: th.common.confirm,
      cancelText: th.common.cancel,
      onOk: () =>
        run(
          () => deleteTimeOffAction(props.slug, { timeOffId: entry.id }),
          () => {
            setWarning((current) => (current?.id === entry.id ? null : current));
            setNotice({ kind: 'success', text: t.removed });
          },
        ),
    });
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
      {warning && (
        <Alert
          type="warning"
          showIcon
          title={t.conflictsTitle}
          description={
            <>
              <p>{t.conflictsHelp}</p>
              <ul>
                {warning.conflicts.map((item) => (
                  <li key={item.referenceCode}>
                    {t.conflictRange(
                      formatInZone(item.startsAt, warning.timezone),
                      formatInZone(item.endsAt, warning.timezone),
                    )}
                    <br />
                    {t.conflictDetails(
                      item.serviceName,
                      item.staffName,
                      item.customerName,
                      item.referenceCode,
                    )}
                  </li>
                ))}
              </ul>
            </>
          }
        />
      )}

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
                <Button disabled={pending} onClick={() => onDelete(entry)}>
                  {t.remove}
                  <span className={styles.srOnly}> {label(entry)}</span>
                </Button>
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
          <label htmlFor="time-off-startDate">
            {t.startDate}
            <LocalDatePicker
              id="time-off-startDate"
              value={startDate}
              status={fields.startDate ? 'error' : undefined}
              onChange={(value) => {
                const next = value ?? '';
                setStartDate(next);
                // Keep a single-day entry the default: move the end along when it was before.
                if (endDate < next) setEndDate(next);
              }}
            />
          </label>
          {fields.startDate && <span role="alert">{fields.startDate}</span>}
          <label htmlFor="time-off-endDate">
            {t.endDate}
            <LocalDatePicker
              id="time-off-endDate"
              value={endDate}
              status={fields.endDate ? 'error' : undefined}
              onChange={(value) => setEndDate(value ?? '')}
            />
          </label>
          <span>{t.endDateHelp}</span>
          {fields.endDate && <span role="alert">{fields.endDate}</span>}
          <fieldset className={styles.fieldset}>
            <legend className={styles.legend}>{t.appliesTo}</legend>
            <Radio.Group
              value={scope}
              onChange={(e) => setScope(e.target.value)}
              options={[
                { value: 'shop', label: t.wholeShop },
                { value: 'staff', label: t.oneStaff, disabled: props.staff.length === 0 },
              ]}
            />
          </fieldset>
          {scope === 'staff' && (
            <div>
              <label htmlFor="time-off-staffId">{t.staff}</label>
              <Select
                id="time-off-staffId"
                value={staffId}
                status={fields.staffId ? 'error' : undefined}
                onChange={setStaffId}
                options={props.staff.map((s) => ({ value: s.id, label: s.displayName }))}
              />
              {fields.staffId && (
                <span id="time-off-staffId-error" role="alert">
                  {fields.staffId}
                </span>
              )}
            </div>
          )}
          <label htmlFor="time-off-reason">
            {t.reason}
            <Input
              id="time-off-reason"
              maxLength={TIME_OFF_REASON_MAX_LENGTH}
              autoComplete="off"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </label>
          <span>{t.reasonHelp}</span>
          {fields.reason && <span role="alert">{fields.reason}</span>}
          <div>
            <Button type="primary" htmlType="submit" loading={pending}>
              {pending ? t.adding : t.add}
            </Button>
          </div>
        </form>
      </section>
    </div>
  );
}
