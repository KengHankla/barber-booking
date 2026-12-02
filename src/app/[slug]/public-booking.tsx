'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { th } from '@/i18n/th';
import {
  formatLocalDate,
  formatLocalWeekday,
  isLocalDate,
  systemTimeZone,
} from '@/lib/time/format';
import {
  createDateStripFromLocalDate,
  formatSlotLabel,
  readBookingParams,
  writeBookingParams,
} from './booking-logic';
import styles from './public-booking.module.css';

interface Service {
  id: string;
  name: string;
  durationMinutes: number;
  priceMinor: number;
  depositMinor: number;
}
interface Staff {
  id: string;
  displayName: string;
  serviceIds: string[];
}
interface Slot {
  startsAt: string;
  endsAt: string;
  availableStaffIds?: string[];
  staffId?: string;
}

export function PublicBooking({
  slug,
  shopName,
  timezone,
  offset,
  today,
  currency,
  services,
  staff,
  initialSelection,
}: {
  slug: string;
  shopName: string;
  timezone: string;
  offset: string;
  today: string;
  currency: string;
  services: Service[];
  staff: Staff[];
  initialSelection: { serviceId: string; staffId: string; date: string };
}) {
  const [selection, setSelection] = useState(initialSelection);
  const [slots, setSlots] = useState<Slot[]>([]);
  const [nextAvailableDate, setNextAvailableDate] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [offline, setOffline] = useState(false);
  const [deviceZone, setDeviceZone] = useState<string | null>(null);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [reload, setReload] = useState(0);

  const currentService = services.find((item) => item.id === selection.serviceId);
  const eligibleStaff = staff.filter((item) => item.serviceIds.includes(selection.serviceId));
  const dates = useMemo(() => createDateStripFromLocalDate(today), [today]);
  const update = useCallback((change: Partial<typeof selection>, push = true) => {
    const params = writeBookingParams(new URLSearchParams(window.location.search), change);
    const query = params.toString();
    window.history[push ? 'pushState' : 'replaceState'](
      {},
      '',
      `${window.location.pathname}${query ? `?${query}` : ''}`,
    );
    setSelection(readBookingParams(params));
    setSelectedSlot('');
  }, []);

  useEffect(() => {
    const onPopState = () =>
      setSelection(readBookingParams(new URLSearchParams(window.location.search)));
    window.addEventListener('popstate', onPopState);
    queueMicrotask(() => setDeviceZone(systemTimeZone()));
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (!currentService || !selection.date || !isLocalDate(selection.date)) return;
    const controller = new AbortController();
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        setLoading(true);
        setError(false);
        setOffline(false);
      }
    });
    const query = new URLSearchParams({ serviceId: currentService.id, date: selection.date });
    if (selection.staffId && selection.staffId !== 'any') query.set('staffId', selection.staffId);
    fetch(`/api/public/${encodeURIComponent(slug)}/availability?${query}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('availability');
        return response.json() as Promise<{ slots: Slot[]; nextAvailableDate: string | null }>;
      })
      .then((data) => {
        setSlots(data.slots);
        setNextAvailableDate(data.nextAvailableDate);
      })
      .catch((cause: unknown) => {
        if (!(cause instanceof DOMException && cause.name === 'AbortError')) {
          setOffline(!navigator.onLine);
          setError(true);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [currentService, selection.date, selection.staffId, slug, reload]);

  const selectedServiceForPrice = useMemo(
    () => new Intl.NumberFormat('th-TH', { style: 'currency', currency, maximumFractionDigits: 2 }),
    [currency],
  );
  const ready = Boolean(
    currentService &&
    (selection.staffId === 'any' || eligibleStaff.some((item) => item.id === selection.staffId)) &&
    selection.date,
  );
  const step = !currentService ? 'service' : !selection.date ? 'staff' : 'date';

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <a href={`/${slug}`} className={styles.brand}>
          {shopName}
        </a>
        <span>{th.publicBooking.stepper(step === 'service' ? 1 : step === 'staff' ? 2 : 3)}</span>
      </header>
      <h1>
        {step === 'service'
          ? th.publicBooking.services
          : step === 'staff'
            ? th.publicBooking.staff
            : th.publicBooking.date}
      </h1>
      {currentService && (
        <p className={styles.summary}>
          {currentService.name} · {th.publicBooking.duration(currentService.durationMinutes)}
        </p>
      )}

      {step === 'service' && (
        <div className={styles.options} role="radiogroup" aria-label={th.publicBooking.services}>
          {services.map((service) => (
            <button
              key={service.id}
              type="button"
              role="radio"
              aria-checked={selection.serviceId === service.id}
              className={`${styles.option} ${selection.serviceId === service.id ? styles.selected : ''}`}
              onClick={() => update({ serviceId: service.id, staffId: '', date: '' })}
            >
              <strong>{service.name}</strong>
              <span>
                {th.publicBooking.duration(service.durationMinutes)} ·{' '}
                {selectedServiceForPrice.format(service.priceMinor / 100)}
              </span>
              {service.depositMinor > 0 && (
                <small>
                  {th.publicBooking.deposit(
                    selectedServiceForPrice.format(service.depositMinor / 100),
                  )}
                </small>
              )}
            </button>
          ))}
        </div>
      )}

      {step === 'staff' && (
        <div className={styles.options} role="radiogroup" aria-label={th.publicBooking.staff}>
          {eligibleStaff.length > 0 && (
            <button
              type="button"
              role="radio"
              aria-checked={selection.staffId === 'any'}
              className={`${styles.option} ${selection.staffId === 'any' ? styles.selected : ''}`}
              onClick={() => update({ staffId: 'any', date: '' })}
            >
              <strong>{th.publicBooking.anyStaff}</strong>
              <span>{th.publicBooking.anyStaffHelp}</span>
            </button>
          )}
          {eligibleStaff.map((person) => (
            <button
              key={person.id}
              type="button"
              role="radio"
              aria-checked={selection.staffId === person.id}
              className={`${styles.option} ${selection.staffId === person.id ? styles.selected : ''}`}
              onClick={() => update({ staffId: person.id, date: '' })}
            >
              <strong>{person.displayName}</strong>
            </button>
          ))}
          {eligibleStaff.length === 0 && <p role="status">{th.publicBooking.noEligibleStaff}</p>}
        </div>
      )}

      {step === 'date' && (
        <>
          <section aria-label={th.publicBooking.chooseDate}>
            <h2>{th.publicBooking.chooseDate}</h2>
            <div className={styles.dateStrip}>
              {dates.map((date) => (
                <button
                  key={date.date}
                  type="button"
                  aria-pressed={selection.date === date.date}
                  className={`${styles.date} ${selection.date === date.date ? styles.selectedDate : ''}`}
                  onClick={() => update({ date: date.date })}
                >
                  <span>{date.weekday}</span>
                  <strong>{date.date.slice(8, 10)}</strong>
                </button>
              ))}
            </div>
          </section>
          <section className={styles.slotSection} aria-busy={loading}>
            <h2>
              {formatLocalWeekday(selection.date, 'long')} {formatLocalDate(selection.date)}
            </h2>
            <p className={styles.zone}>{th.publicBooking.shopTime(timezone, offset)}</p>
            {deviceZone && deviceZone !== timezone && (
              <p className={styles.zoneWarning} role="note">
                {th.publicBooking.timezoneWarning(timezone, offset)}
              </p>
            )}
            {loading && slots.length === 0 && (
              <div className={styles.slotGrid} aria-label={th.publicBooking.loading}>
                {Array.from({ length: 8 }, (_, index) => (
                  <span key={index} className={styles.skeleton} />
                ))}
              </div>
            )}
            {!loading && error && (
              <div role="alert">
                <p>{offline ? th.publicBooking.offline : th.publicBooking.loadError}</p>
                <button type="button" onClick={() => setReload((value) => value + 1)}>
                  {th.publicBooking.retry}
                </button>
              </div>
            )}
            {!error && slots.length > 0 && (
              <div className={`${styles.slotGrid} ${loading ? styles.staleSlots : ''}`}>
                {slots.map((slot) => (
                  <button
                    key={`${slot.startsAt}-${slot.endsAt}`}
                    type="button"
                    aria-pressed={selectedSlot === slot.startsAt}
                    className={`${styles.slot} ${selectedSlot === slot.startsAt ? styles.selectedSlot : ''}`}
                    onClick={() => setSelectedSlot(slot.startsAt)}
                  >
                    {selectedSlot === slot.startsAt && <span aria-hidden="true">{'\u2713 '}</span>}
                    {formatSlotLabel(slot.startsAt, timezone)}
                  </button>
                ))}
              </div>
            )}
            {!loading && !error && slots.length === 0 && (
              <div className={styles.empty}>
                <p>{th.publicBooking.empty}</p>
                {nextAvailableDate ? (
                  <p>
                    {th.publicBooking.nextAvailable(formatLocalDate(nextAvailableDate))}{' '}
                    <button type="button" onClick={() => update({ date: nextAvailableDate })}>
                      {th.publicBooking.seeDate}
                    </button>
                  </p>
                ) : (
                  <p>{th.publicBooking.noAvailability}</p>
                )}
              </div>
            )}
            <p className={styles.zone}>{th.publicBooking.timezoneNote}</p>
          </section>
        </>
      )}

      <footer className={styles.footer}>
        {ready && (
          <p>
            {th.publicBooking.selected}: {selection.date ? formatLocalDate(selection.date) : ''}
            {selectedSlot ? ` · ${formatSlotLabel(selectedSlot, timezone)}` : ''}
          </p>
        )}
        <button
          type="button"
          className={styles.next}
          disabled={step !== 'staff' || !selection.staffId}
          onClick={() => update({ date: today })}
        >
          {th.publicBooking.next}
        </button>
        {step === 'date' && <small>{th.publicBooking.comingSoon}</small>}
      </footer>
    </main>
  );
}
