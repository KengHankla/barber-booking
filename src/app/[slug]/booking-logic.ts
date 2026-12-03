import {
  formatInZone,
  formatLocalDate,
  formatLocalWeekday,
  isLocalDate,
  localDateOf,
  type LocalDate,
} from '@/lib/time/format';

export interface DateOption {
  date: LocalDate;
  weekday: string;
  label: string;
}

export function createDateStrip(now: Date, timezone: string): DateOption[] {
  return createDateStripFromDate(localDateOf(now, timezone));
}

function createDateStripFromDate(first: LocalDate): DateOption[] {
  return Array.from({ length: 14 }, (_, index) => {
    const date = new Date(Date.parse(`${first}T00:00:00Z`) + index * 86_400_000)
      .toISOString()
      .slice(0, 10);
    return { date, weekday: formatLocalWeekday(date), label: formatLocalDate(date) };
  });
}

export function createDateStripFromLocalDate(today: LocalDate): DateOption[] {
  return createDateStripFromDate(today);
}

export function formatSlotLabel(iso: string, timezone: string): string {
  return formatInZone(new Date(iso), timezone, 'time');
}

export function readBookingParams(params: URLSearchParams) {
  return {
    serviceId: params.get('service') ?? '',
    staffId: params.get('staff') ?? '',
    date: params.get('date') ?? '',
  };
}

export function resolveBookingParams(
  params: URLSearchParams,
  services: { id: string }[],
  staff: { id: string; serviceIds: string[] }[],
  today: LocalDate,
) {
  const raw = readBookingParams(params);
  const service = services.find((item) => item.id === raw.serviceId);
  if (!service) return { serviceId: '', staffId: '', date: '' };
  const person = staff.find(
    (item) => item.id === raw.staffId && item.serviceIds.includes(service.id),
  );
  const staffId = raw.staffId === 'any' ? 'any' : (person?.id ?? '');
  const validStaff = !raw.staffId || raw.staffId === 'any' || Boolean(person);
  const date = validStaff && isLocalDate(raw.date) && raw.date >= today ? raw.date : '';
  return { serviceId: service.id, staffId: date && !raw.staffId ? 'any' : staffId, date };
}

export function writeBookingParams(
  current: URLSearchParams,
  values: Partial<ReturnType<typeof readBookingParams>>,
) {
  const next = new URLSearchParams(current);
  for (const [key, param] of [
    ['serviceId', 'service'],
    ['staffId', 'staff'],
    ['date', 'date'],
  ] as const) {
    const value = values[key];
    if (value !== undefined) {
      if (value) next.set(param, value);
      else next.delete(param);
    }
  }
  return next;
}
