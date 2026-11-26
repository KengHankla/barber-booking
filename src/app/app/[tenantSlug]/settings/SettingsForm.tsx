'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, useTransition, type FormEvent } from 'react';
import { TextField } from '@/components/ui/TextField';
import ui from '@/components/ui/ui.module.css';
import { th } from '@/i18n/th';
import { formatInZone, utcOffsetLabel } from '@/lib/time';
import { SHOP_NAME_MAX_LENGTH } from '@/server/modules/tenants/schema';
import { updateShopSettingsAction } from './actions';
import styles from './settings.module.css';

const t = th.settings;

type Notice = { kind: 'success' | 'error'; text: string } | null;
type Fields = Partial<Record<'name' | 'timezone', string>>;

/** Searchable IANA zone list: the filter box narrows the select; the selected zone stays listed. */
function filterZones(zones: string[], query: string, selected: string): string[] {
  const q = query.trim().toLowerCase().replace(/\s+/g, '_');
  if (!q) return zones;
  const matches = zones.filter((zone) => zone.toLowerCase().includes(q));
  return matches.includes(selected) ? matches : [selected, ...matches];
}

export function SettingsForm(props: {
  slug: string;
  initial: { name: string; timezone: string };
  timezoneLocked: boolean;
  timezones: string[];
  /** Server time at render, so the first client render matches the server HTML. */
  nowIso: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(props.initial.name);
  const [timezone, setTimezone] = useState(props.initial.timezone);
  const [query, setQuery] = useState('');
  const [fields, setFields] = useState<Fields>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [now, setNow] = useState(() => new Date(props.nowIso));

  // Keep "current shop time" fresh so the owner can check the zone against a real clock.
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const options = useMemo(
    () => filterZones(props.timezones, query, timezone),
    [props.timezones, query, timezone],
  );
  const zoneChanged = timezone !== props.initial.timezone;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setFields({});
    setNotice(null);
    startTransition(async () => {
      const result = await updateShopSettingsAction(props.slug, { name, timezone });
      if (result.ok) {
        setNotice({ kind: 'success', text: t.saved });
        router.refresh();
        return;
      }
      const errorFields: Fields = {
        name: result.error.fields?.name,
        timezone: result.error.fields?.timezone,
      };
      setFields(errorFields);
      const hasFieldError = Boolean(errorFields.name || errorFields.timezone);
      setNotice({ kind: 'error', text: hasFieldError ? t.errorSummary : result.error.message });
      const first = errorFields.name ? 'shop-name' : errorFields.timezone ? 'timezone' : null;
      if (first) document.getElementById(first)?.focus();
    });
  };

  const describedBy = [
    'timezone-now',
    props.timezoneLocked && 'timezone-locked',
    zoneChanged && 'timezone-warning',
    fields.timezone && 'timezone-error',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={styles.stack} aria-busy={pending}>
      <div>
        <h1 className={styles.title}>{t.title}</h1>
        <p className={styles.meta}>{t.intro}</p>
      </div>

      <div aria-live="polite">
        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={notice.kind === 'error' ? ui.danger : ui.successAlert}
          >
            {notice.text}
            {notice.kind === 'error' && (fields.name || fields.timezone) && (
              <ul>
                {fields.name && <li>{fields.name}</li>}
                {fields.timezone && <li>{fields.timezone}</li>}
              </ul>
            )}
          </div>
        )}
      </div>

      <form className={styles.form} onSubmit={onSubmit} noValidate>
        <TextField
          id="shop-name"
          name="name"
          label={t.name}
          required
          maxLength={SHOP_NAME_MAX_LENGTH}
          autoComplete="organization"
          value={name}
          error={fields.name}
          onChange={(e) => setName(e.target.value)}
        />

        <TextField
          id="shop-slug"
          name="slug"
          label={t.slug}
          value={props.slug}
          readOnly
          help={t.slugHelp}
        />

        <TextField
          id="timezone-search"
          name="timezoneSearch"
          type="search"
          label={t.timezoneSearch}
          help={options.length === 0 ? t.timezoneNoMatch : t.timezoneSearchHelp}
          value={query}
          disabled={props.timezoneLocked}
          autoComplete="off"
          onChange={(e) => setQuery(e.target.value)}
        />

        <div className={ui.field}>
          <label htmlFor="timezone" className={ui.label}>
            {t.timezone}
            <span className={ui.required}>{th.common.required}</span>
          </label>
          <select
            id="timezone"
            name="timezone"
            className={styles.select}
            required
            aria-required
            disabled={props.timezoneLocked}
            aria-invalid={fields.timezone ? true : undefined}
            aria-describedby={describedBy}
            value={timezone}
            onChange={(e) => setTimezone(e.target.value)}
          >
            {options.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
          <span
            id="timezone-now"
            className={`${ui.help} ${styles.clock}`}
            // Server and browser ICU may differ slightly in Thai date text; the client value wins.
            suppressHydrationWarning
          >
            {t.currentTime(
              formatInZone(now, timezone, 'dateTime'),
              timezone,
              utcOffsetLabel(now, timezone),
            )}
          </span>
          {props.timezoneLocked && (
            <span id="timezone-locked" className={ui.help}>
              {t.timezoneLocked}
            </span>
          )}
          {zoneChanged && (
            <span id="timezone-warning" className={ui.warning}>
              {t.timezoneWarning}
            </span>
          )}
          {fields.timezone && (
            <span id="timezone-error" className={ui.error}>
              <span aria-hidden="true">!</span>
              {fields.timezone}
            </span>
          )}
        </div>

        <div>
          <button type="submit" className={`${ui.button} ${ui.primary}`} disabled={pending}>
            {pending ? t.submitting : t.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
