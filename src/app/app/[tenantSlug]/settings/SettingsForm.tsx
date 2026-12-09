'use client';

import { Button, Form, Input, Select, Typography } from 'antd';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition } from 'react';
import { toFormFailure, type ActionNotice } from '@/components/admin/action-errors';
import { ActionNoticeArea, requiredMark } from '@/components/admin/form-kit';
import { th } from '@/i18n/th';
import { formatInZone, utcOffsetLabel } from '@/lib/time';
import { SHOP_NAME_MAX_LENGTH } from '@/server/modules/tenants/schema';
import { updateShopSettingsAction } from './actions';
import styles from './settings.module.css';

const t = th.settings;

interface Values {
  name: string;
  timezone: string;
}

/** Form order: focus goes to the first field with a server error. */
const FIELDS = ['name', 'timezone'] as const;

/** "new york" finds America/New_York: case-insensitive, spaces match underscores. */
function zoneMatches(query: string, zone: string): boolean {
  const q = query.trim().toLowerCase().replace(/\s+/g, '_');
  return zone.toLowerCase().includes(q);
}

/**
 * S6 shop settings (US-09). antd reference page for the dashboard (ADR-0008):
 * Form + Server Action through tenantAction, server-side validation only (Zod in the action),
 * field errors from ActionResult mapped with toFormFailure.
 */
export function SettingsForm(props: {
  slug: string;
  initial: Values;
  timezoneLocked: boolean;
  timezones: string[];
  /** Server time at render, so the first client render matches the server HTML. */
  nowIso: string;
}) {
  const router = useRouter();
  const [form] = Form.useForm<Values>();
  const [pending, startTransition] = useTransition();
  const [notice, setNotice] = useState<ActionNotice>(null);
  const [now, setNow] = useState(() => new Date(props.nowIso));
  const timezone = Form.useWatch('timezone', form) ?? props.initial.timezone;

  // Keep "current shop time" fresh so the owner can check the zone against a real clock.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const options = useMemo(
    () => props.timezones.map((zone) => ({ value: zone, label: zone })),
    [props.timezones],
  );
  const zoneChanged = timezone !== props.initial.timezone;

  const onFinish = (values: Values) => {
    if (pending) return;
    setNotice(null);
    form.setFields(FIELDS.map((name) => ({ name, errors: [] })));
    startTransition(async () => {
      const result = await updateShopSettingsAction(props.slug, values);
      if (result.ok) {
        setNotice({ kind: 'success', text: t.saved });
        router.refresh();
        return;
      }
      const failure = toFormFailure(result.error, FIELDS, t.errorSummary);
      form.setFields(failure.fields);
      setNotice(failure.notice);
      if (failure.firstField) form.focusField(failure.firstField);
    });
  };

  return (
    <div className={styles.stack} aria-busy={pending}>
      <div>
        <Typography.Title level={1} className={styles.title}>
          {t.title}
        </Typography.Title>
        <Typography.Paragraph type="secondary" className={styles.meta}>
          {t.intro}
        </Typography.Paragraph>
      </div>

      <ActionNoticeArea notice={notice} />

      <Form<Values>
        form={form}
        name="settings"
        layout="vertical"
        requiredMark={requiredMark}
        initialValues={props.initial}
        onFinish={onFinish}
        className={styles.form}
      >
        <Form.Item name="name" label={t.name} required>
          <Input maxLength={SHOP_NAME_MAX_LENGTH} autoComplete="organization" />
        </Form.Item>

        {/* Display only (no `name`): antd wires no ids here, so link the help text by hand. */}
        <Form.Item
          label={t.slug}
          htmlFor="settings_slug"
          extra={<span id="settings_slug_help">{t.slugHelp}</span>}
        >
          <Input
            id="settings_slug"
            value={props.slug}
            readOnly
            aria-describedby="settings_slug_help"
          />
        </Form.Item>

        <Form.Item
          name="timezone"
          label={t.timezone}
          required
          extra={
            <span className={styles.extra}>
              {/* Server and browser ICU may differ slightly in Thai date text; client wins. */}
              <span className={styles.clock} suppressHydrationWarning>
                {t.currentTime(
                  formatInZone(now, timezone, 'dateTime'),
                  timezone,
                  utcOffsetLabel(now, timezone),
                )}
              </span>
              <span>
                {props.timezoneLocked ? t.errors.timezoneHasUpcoming : t.timezoneSearchHelp}
              </span>
              {zoneChanged && <span className={styles.warning}>{t.timezoneWarning}</span>}
            </span>
          }
        >
          <Select
            options={options}
            disabled={props.timezoneLocked}
            showSearch={{
              filterOption: (input, option) => zoneMatches(input, option?.value ?? ''),
            }}
            notFoundContent={t.timezoneNoMatch}
          />
        </Form.Item>

        <Form.Item>
          <Button type="primary" htmlType="submit" loading={pending}>
            {pending ? t.submitting : t.submit}
          </Button>
        </Form.Item>
      </Form>
    </div>
  );
}
