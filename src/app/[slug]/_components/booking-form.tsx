'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { th } from '@/i18n/th';
import { formatInZone, systemTimeZone } from '@/lib/time/format';
import type { ErrorBody } from '@/lib/errors';
import {
  bookingPayload,
  customerFields,
  submissionError,
  type CustomerDetails,
  type CustomerErrors,
} from './booking-submit';
import styles from '@/app/[slug]/public-booking.module.css';

export function BookingForm({
  slug,
  timezone,
  thaiShop,
  slot,
  serviceName,
  staffName,
  details,
  setDetails,
  idempotencyKey,
  onBack,
  onReselect,
}: {
  slug: string;
  timezone: string;
  thaiShop: boolean;
  slot: { serviceId: string; staffId: string; startsAt: string };
  serviceName: string;
  staffName: string;
  details: CustomerDetails;
  setDetails: (details: CustomerDetails) => void;
  idempotencyKey: string;
  onBack: () => void;
  onReselect: (message: string, rejected: string | null) => void;
}) {
  const copy = th.publicBooking;
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const banner = useRef<HTMLParagraphElement>(null);
  const inFlight = useRef(false);
  const [pending, setPending] = useState(false);
  const [wait, setWait] = useState(0);
  const [feedback, setFeedback] = useState<{ fields: CustomerErrors; message: string }>({
    fields: {},
    message: '',
  });

  useEffect(() => {
    const first = customerFields.find((field) => feedback.fields[field]);
    if (first) form.current?.querySelector<HTMLInputElement>(`input[name="${first}"]`)?.focus();
    else if (feedback.message) banner.current?.focus();
  }, [feedback]);

  useEffect(() => {
    if (!wait) return;
    const timer = window.setTimeout(() => setWait(0), wait * 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current || wait) return;
    const payload = bookingPayload(
      details,
      slot,
      idempotencyKey,
      systemTimeZone() || timezone,
      thaiShop,
    );
    const fields: CustomerErrors = {};
    if (!payload.customerName) fields.customerName = copy.errors.nameRequired;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.customerEmail))
      fields.customerEmail = copy.errors.emailInvalid;
    if (payload.customerPhone && !/^\+[1-9]\d{1,14}$/.test(payload.customerPhone))
      fields.customerPhone = copy.errors.phoneInvalid;
    if (Object.keys(fields).length) {
      setFeedback({ fields, message: '' });
      return;
    }

    inFlight.current = true;
    setPending(true);
    setFeedback({ fields: {}, message: '' });
    let navigating = false;
    try {
      const response = await fetch(`/api/public/${encodeURIComponent(slug)}/appointments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      if (response.status === 201) {
        const { referenceCode, manageLink } = (await response.json()) as {
          referenceCode: string;
          manageLink: string;
        };
        const token = manageLink.slice(3);
        router.replace(
          `/${encodeURIComponent(slug)}/confirmed/${encodeURIComponent(referenceCode)}?t=${encodeURIComponent(token)}`,
        );
        navigating = true;
        return;
      }

      const body = ((await response.json().catch(() => null)) ?? {}) as Partial<ErrorBody>;
      const error = submissionError(response.status, body, response.headers.get('Retry-After'));
      if (error.reselect) {
        onReselect(error.message, error.reselect === 'taken' ? slot.startsAt : null);
      } else {
        setFeedback(error);
        setWait(error.wait);
      }
    } catch {
      setFeedback({ fields: {}, message: copy.submitError });
    } finally {
      if (!navigating) {
        inFlight.current = false;
        setPending(false);
      }
    }
  }

  const labels = {
    customerName: copy.customerName,
    customerEmail: copy.customerEmail,
    customerPhone: copy.customerPhone,
  };
  const types = { customerName: 'text', customerEmail: 'email', customerPhone: 'tel' };
  const autocomplete = { customerName: 'name', customerEmail: 'email', customerPhone: 'tel' };

  return (
    <>
      <p>
        {serviceName} · {staffName}
      </p>
      <p>
        {formatInZone(new Date(slot.startsAt), timezone)} · {copy.timezoneName(timezone)}
      </p>
      <form ref={form} noValidate onSubmit={submit} className={styles.form} aria-busy={pending}>
        {feedback.message && (
          <p ref={banner} tabIndex={-1} role="alert" className={styles.warning}>
            {feedback.message}
          </p>
        )}
        {customerFields.map((field) => (
          <div className={styles.field} key={field}>
            <label htmlFor={field}>{labels[field]}</label>
            <input
              id={field}
              name={field}
              type={types[field]}
              autoComplete={autocomplete[field]}
              required={field !== 'customerPhone'}
              readOnly={pending}
              value={details[field]}
              onChange={(event) => setDetails({ ...details, [field]: event.target.value })}
              aria-invalid={Boolean(feedback.fields[field])}
              aria-describedby={
                [
                  field === 'customerPhone' ? 'phone-help' : '',
                  feedback.fields[field] ? `${field}-error` : '',
                ]
                  .filter(Boolean)
                  .join(' ') || undefined
              }
            />
            {field === 'customerPhone' && <small id="phone-help">{copy.phoneHelp}</small>}
            {feedback.fields[field] && (
              <small id={`${field}-error`} className={styles.fieldError}>
                {feedback.fields[field]}
              </small>
            )}
          </div>
        ))}
        <button className={styles.next} type="submit" disabled={pending || wait > 0}>
          {pending ? copy.submitting : copy.confirm}
        </button>
        <button type="button" disabled={pending} onClick={onBack}>
          {copy.changeTime}
        </button>
      </form>
    </>
  );
}
