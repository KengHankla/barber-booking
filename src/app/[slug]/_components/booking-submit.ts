import { th } from '@/i18n/th';
import type { ErrorBody } from '@/lib/errors';

export const customerFields = ['customerName', 'customerEmail', 'customerPhone'] as const;
export type CustomerField = (typeof customerFields)[number];
export type CustomerDetails = Record<CustomerField, string>;
export type CustomerErrors = Partial<CustomerDetails>;

export function bookingPayload(
  details: CustomerDetails,
  slot: { serviceId: string; staffId: string; startsAt: string },
  idempotencyKey: string,
  customerTimezone: string,
  thaiShop = false,
) {
  const phone = details.customerPhone.trim();
  const customerPhone = thaiShop && /^0[1-9]\d{7,8}$/.test(phone) ? `+66${phone.slice(1)}` : phone;
  return {
    ...slot,
    customerName: details.customerName.trim(),
    customerEmail: details.customerEmail.trim(),
    ...(customerPhone ? { customerPhone } : {}),
    idempotencyKey,
    customerTimezone,
  };
}

export function submissionError(
  status: number,
  body: Partial<ErrorBody>,
  retryAfter: string | null,
) {
  const copy = th.publicBooking;
  const fields: CustomerErrors = {};
  let message: string = copy.submitError;
  let reselect: 'taken' | 'time' | undefined;
  let wait = 0;
  if (status === 400) {
    for (const field of customerFields) {
      if (body.fields?.[field]) fields[field] = body.fields[field];
    }
    message = body.fields?.startsAt ?? (Object.keys(fields).length ? '' : copy.errors.inputInvalid);
  } else if (status === 422) {
    message = body.fields?.startsAt ?? copy.errors.slotUnavailable;
    reselect = 'time';
  } else if (status === 409 && body.code === 'SLOT_TAKEN') {
    message = copy.slotTaken;
    reselect = 'taken';
  } else if (status === 429) {
    wait = retryAfter && /^\d+$/.test(retryAfter) ? Math.min(Number(retryAfter), 86400) : 60;
    message = copy.retryAfter(wait);
  } else if (status === 404) {
    message = copy.errors.inputInvalid;
  }
  return { fields, message, reselect, wait };
}

export function nearestSlots<T extends { startsAt: string }>(slots: T[], rejected: string) {
  const instant = Date.parse(rejected);
  return slots
    .filter((slot) => Date.parse(slot.startsAt) !== instant)
    .sort((a, b) => {
      const first = Date.parse(a.startsAt);
      const second = Date.parse(b.startsAt);
      return Math.abs(first - instant) - Math.abs(second - instant) || first - second;
    })
    .slice(0, 3);
}
