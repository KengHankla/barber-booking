'use client';

import { useRouter } from 'next/navigation';
import { Alert, App, Button, Checkbox, Select } from 'antd';
import { useState, type FormEvent } from 'react';
import { NoticeArea, useActionRunner } from '@/components/admin/action-runner';
import { th } from '@/i18n/th';
import { formatMinuteOfDay, MINUTES_PER_DAY } from '@/lib/time';
import { MAX_RANGES_PER_DAY } from '@/server/modules/schedule/schema';
import type { DaySchedule, StaffOption, TimeRange } from '@/server/modules/schedule/service';
import manage from '@/app/app/manage.module.css';
import styles from './schedule.module.css';
import { copyScheduleAction, saveScheduleAction } from './actions';

const t = th.schedule;

/** Select options every 15 minutes, 00:00-24:00 (screens.md S3; native time inputs stop at 23:59). */
const STEP = 15;
const TIME_OPTIONS = Array.from({ length: MINUTES_PER_DAY / STEP + 1 }, (_, i) => i * STEP);
const DEFAULT_SHIFT: TimeRange = { startMinute: 9 * 60, endMinute: 18 * 60 };
const DEFAULT_BREAK: TimeRange = { startMinute: 12 * 60, endMinute: 13 * 60 };

type Kind = 'shifts' | 'breaks';

function TimeSelect(props: {
  id: string;
  label: string;
  value: number;
  invalid: boolean;
  describedBy?: string;
  onChange: (minute: number) => void;
}) {
  // A saved value off the 15-minute grid (e.g. 09:10 from the API) stays selectable.
  const options = TIME_OPTIONS.includes(props.value)
    ? TIME_OPTIONS
    : [...TIME_OPTIONS, props.value].sort((a, b) => a - b);
  return (
    <label className={styles.time}>
      <span className={styles.timeLabel}>{props.label}</span>
      <Select
        id={props.id}
        value={props.value}
        aria-invalid={props.invalid || undefined}
        aria-describedby={props.describedBy}
        status={props.invalid ? 'error' : undefined}
        onChange={(value: number) => props.onChange(value)}
        options={options.map((m) => ({ value: m, label: formatMinuteOfDay(m) }))}
      />
    </label>
  );
}

export function ScheduleEditor(props: {
  slug: string;
  zoneNote: string;
  staff: StaffOption;
  days: DaySchedule[];
  allStaff: StaffOption[];
}) {
  const router = useRouter();
  const { modal } = App.useApp();
  const { pending, notice, setNotice, run } = useActionRunner();
  const [days, setDays] = useState<DaySchedule[]>(props.days);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [targets, setTargets] = useState<string[]>([]);
  const base = `/app/${encodeURIComponent(props.slug)}`;
  const others = props.allStaff.filter((s) => s.id !== props.staff.id);
  const neverSet = props.days.every((d) => d.shifts.length === 0);

  const update = (index: number, change: (day: DaySchedule) => DaySchedule) => {
    setDays((all) => all.map((d, i) => (i === index ? change(d) : d)));
    setDirty(true);
    // Row indexes may shift; old messages would point at the wrong row.
    setErrors({});
  };
  const setRange = (index: number, kind: Kind, j: number, patch: Partial<TimeRange>) =>
    update(index, (d) => ({
      ...d,
      [kind]: d[kind].map((r, k) => (k === j ? { ...r, ...patch } : r)),
    }));
  const addRange = (index: number, kind: Kind) =>
    update(index, (d) => {
      const last = d[kind].at(-1);
      const next =
        kind === 'breaks'
          ? DEFAULT_BREAK
          : last && last.endMinute + 60 <= MINUTES_PER_DAY
            ? {
                startMinute: last.endMinute + 60,
                endMinute: Math.min(MINUTES_PER_DAY, last.endMinute + 180),
              }
            : DEFAULT_SHIFT;
      return { ...d, [kind]: [...d[kind], next] };
    });
  const removeRange = (index: number, kind: Kind, j: number) =>
    update(index, (d) => ({ ...d, [kind]: d[kind].filter((_, k) => k !== j) }));
  const setOpen = (index: number, open: boolean) =>
    update(index, (d) =>
      open ? { ...d, shifts: [DEFAULT_SHIFT], breaks: [] } : { ...d, shifts: [], breaks: [] },
    );

  const onSave = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setErrors({});
    run(
      () => saveScheduleAction(props.slug, { staffId: props.staff.id, days }),
      () => {
        setDirty(false);
        setNotice({ kind: 'success', text: t.saved });
      },
      (failure) => {
        const fields = failure.error.fields ?? {};
        if (Object.keys(fields).length === 0) return;
        setErrors(fields);
        setNotice({ kind: 'error', text: t.errorSummary });
        const first = Object.keys(fields)[0]!.split('.').slice(0, 4).join('-');
        document.getElementById(`${first}-start`)?.focus();
      },
    );
  };

  const onCopy = () => {
    if (dirty) {
      setNotice({ kind: 'error', text: t.copyUnsaved });
      return;
    }
    if (targets.length === 0) {
      setNotice({ kind: 'error', text: t.copyNoTarget });
      return;
    }
    modal.confirm({
      title: t.copyConfirm(targets.length),
      okText: th.common.confirm,
      cancelText: th.common.cancel,
      onOk: () =>
        run(
          () =>
            copyScheduleAction(props.slug, { fromStaffId: props.staff.id, toStaffIds: targets }),
          (data) => {
            setTargets([]);
            setNotice({ kind: 'success', text: t.copied(data.copied) });
          },
        ),
    });
  };

  /** Error of one row: its own path or one of its fields (e.g. `.startMinute`). */
  const errorOf = (path: string) =>
    errors[path] ?? errors[`${path}.startMinute`] ?? errors[`${path}.endMinute`];

  const renderRanges = (index: number, kind: Kind) =>
    days[index]![kind].map((r, j) => {
      const path = `days.${index}.${kind}.${j}`;
      const id = `days-${index}-${kind}-${j}`;
      const error = errorOf(path);
      const label = kind === 'shifts' ? t.shift : t.breakLabel;
      return (
        <div key={j} className={styles.range}>
          <span className={styles.rangeLabel}>{label}</span>
          <TimeSelect
            id={`${id}-start`}
            label={t.from}
            value={r.startMinute}
            invalid={Boolean(error)}
            describedBy={error ? `${id}-error` : undefined}
            onChange={(startMinute) => setRange(index, kind, j, { startMinute })}
          />
          <TimeSelect
            id={`${id}-end`}
            label={t.to}
            value={r.endMinute}
            invalid={Boolean(error)}
            describedBy={error ? `${id}-error` : undefined}
            onChange={(endMinute) => setRange(index, kind, j, { endMinute })}
          />
          <Button onClick={() => removeRange(index, kind, j)}>
            {t.remove}
            <span className={manage.srOnly}>
              {' '}
              {label} {formatMinuteOfDay(r.startMinute)}-{formatMinuteOfDay(r.endMinute)}
            </span>
          </Button>
          {error && (
            <span id={`${id}-error`} role="alert" className={styles.rangeError}>
              <span aria-hidden="true">!</span>
              {error}
            </span>
          )}
        </div>
      );
    });

  return (
    <div className={manage.stack} aria-busy={pending}>
      <div className={manage.header}>
        <div>
          <h1 className={manage.title}>{t.title}</h1>
          <p className={manage.meta}>{props.zoneNote}</p>
        </div>
        <label>
          <span>{t.staffPicker}</span>
          <Select
            value={props.staff.id}
            onChange={(id: string) => router.push(`${base}/staff/${id}/schedule`)}
            options={props.allStaff.map((s) => ({
              value: s.id,
              label: `${s.displayName}${s.active ? '' : ` (${th.staff.inactiveBadge})`}`,
            }))}
          />
        </label>
      </div>

      {neverSet && <Alert role="status" type="info" showIcon title={t.notSet} />}

      <NoticeArea notice={notice} />

      <form className={manage.section} onSubmit={onSave} noValidate>
        <ul className={manage.list}>
          {days.map((day, index) => {
            const name = t.weekdays[day.weekday - 1]!;
            const open = day.shifts.length > 0;
            return (
              <li key={day.weekday} className={manage.card}>
                <div className={manage.header}>
                  <h2 className={manage.heading}>{name}</h2>
                  <label className={manage.choice}>
                    <Checkbox
                      checked={open}
                      aria-label={t.openToggle(name)}
                      onChange={(e) => setOpen(index, e.target.checked)}
                    />
                    {open ? th.services.active : t.closedDay}
                  </label>
                </div>
                {open && (
                  <>
                    {renderRanges(index, 'shifts')}
                    {renderRanges(index, 'breaks')}
                    <div className={manage.actions}>
                      {day.shifts.length < MAX_RANGES_PER_DAY && (
                        <Button onClick={() => addRange(index, 'shifts')}>+ {t.addShift}</Button>
                      )}
                      {day.breaks.length < MAX_RANGES_PER_DAY && (
                        <Button onClick={() => addRange(index, 'breaks')}>+ {t.addBreak}</Button>
                      )}
                    </div>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        <div>
          <Button type="primary" htmlType="submit" loading={pending}>
            {pending ? t.submitting : t.submit}
          </Button>
        </div>
      </form>

      <section aria-labelledby="copy-heading" className={manage.section}>
        <h2 id="copy-heading" className={manage.heading}>
          {t.copyHeading}
        </h2>
        {others.length === 0 ? (
          <p className={manage.meta}>{t.noOtherStaff}</p>
        ) : (
          <>
            <p className={manage.meta}>{t.copyHelp}</p>
            <fieldset className={manage.fieldset}>
              <legend className={manage.srOnly}>{t.copyHeading}</legend>
              <div className={manage.choices}>
                {others.map((s) => (
                  <Checkbox
                    key={s.id}
                    className={manage.choice}
                    checked={targets.includes(s.id)}
                    onChange={(e) =>
                      setTargets((all) =>
                        e.target.checked ? [...all, s.id] : all.filter((x) => x !== s.id),
                      )
                    }
                  >
                    {s.displayName}
                  </Checkbox>
                ))}
              </div>
            </fieldset>
            <div>
              <Button aria-disabled={pending} onClick={onCopy}>
                {t.copySubmit}
              </Button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
