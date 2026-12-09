# How Barber Booking prevents double booking

## The problem

Two customers can request the same barber at the same time. Under PostgreSQL's default
`READ COMMITTED` isolation, a separate availability check and insert leaves this race:

| Step | Customer A                | Customer B                                     |
| ---- | ------------------------- | ---------------------------------------------- |
| 1    | Reads 10:00–11:00 as free |                                                |
| 2    |                           | Reads 10:00–11:00 as free                      |
| 3    | Inserts and commits       |                                                |
| 4    |                           | Inserts and commits based on the earlier check |

Without a database constraint, both bookings can commit. An availability check still helps the
customer choose a time, while PostgreSQL makes the final decision when a row is written.

## Options considered

| Option                                  | Trade-off                                                                                                                                |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Check in application code               | Simple and useful for feedback, but two requests can read the same free time.                                                            |
| Staff row lock or advisory lock         | Can protect check-and-insert when every writer takes the same lock. A per-staff lock queues even bookings on different days.             |
| `SERIALIZABLE`                          | Can enforce the invariant with transaction retries. Broader conflicts and retry handling add complexity.                                 |
| Unique start time or preallocated slots | A unique start time catches identical starts. Variable durations require reserving multiple preallocated slots and maintaining the grid. |
| Redis lock                              | Coordinates across processes, with extra infrastructure and a lease that can expire before the database commits.                         |
| PostgreSQL exclusion constraint         | Enforces arbitrary interval overlap on each write. Requires PostgreSQL and `btree_gist`.                                                 |

The original decision and rationale are recorded in [ADR-0002](adr/0002-prevent-double-booking.md).

## The solution

The [migration](../drizzle/0005_appointments.sql) installs `btree_gist` for staff ID equality in
the GiST index and defines:

```sql
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "staff_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("status" IN ('pending_payment', 'confirmed'));
```

PostgreSQL rejects a pair of qualifying rows when both staff IDs are equal and the time ranges
overlap. The same invariant applies to inserts and updates by every writer. The shared
[database error mapper](../src/server/db/errors.ts) translates an exclusion violation
(`23P01`) into `SLOT_TAKEN`.

**What changed under contention.** The original ADR expected the losing insert to report
`23P01`. With plain concurrent inserts, each transaction could place an index entry and
wait for the other, causing PostgreSQL to abort one with `40P01`. The recorded baseline had
1,834 deadlocks in one run, exposed raw failures, missed bookings in the “any staff” path,
and took 180.05 seconds for the concurrency file. The
[booking insert](../src/server/modules/appointments/book.ts) now uses
`ON CONFLICT ON CONSTRAINT appointments_no_overlap DO NOTHING RETURNING ...`.
PostgreSQL handles contention through speculative insertion. An overlap returns zero inserted
rows, which the application treats as `SLOT_TAKEN` after checking for a replay or another
eligible barber. The measured follow-up recorded zero deadlocks and took 15.28 seconds for
the concurrency file. The application retains up to three retries for `40P01` per candidate
after the first attempt. The [API integration tests](../tests/integration/booking.test.ts)
inject that SQLSTATE to exercise recovery, exhaustion, and fallback to another candidate.
The measurements come from the project's [verification report](handoff/reports/DEV-009-fix1.md) (written in Thai).

**Schedule edits.** Booking transactions take a shared lock on the shop's `tenants` row.
[Time-off writes](../src/server/modules/schedule/time-off.ts) and
[settings writes](../src/server/modules/tenants/settings.ts) take an exclusive row lock.
This closes the gap between checking appointments for a day off and saving the day off,
and coordinates bookings with timezone changes. Shared locks are compatible with each other,
so the exclusion constraint decides overlap between bookings.

## Edge cases

- **Partial overlap and adjacent bookings.** 10:00–11:00 overlaps 10:30–11:30. With
  half-open ranges `[start, end)`, 11:00–12:00 can start as soon as the first booking ends.
- **Occupying statuses.** Only `pending_payment` and `confirmed` block time.
  `completed`, `no_show`, `cancelled`, and `expired` release it, so a barber can take
  a walk-in during the remainder of a no-show's slot. This status policy matches
  [the slot engine's `occupies()`](../src/server/modules/availability/slots.ts).
- **Elapsed holds.** The engine ignores a hold at or after its expiry. PostgreSQL still
  blocks on its `pending_payment` row until the status changes, because the index
  predicate must be immutable and cannot call `now()`. Before inserting, booking
  sweeps overlapping elapsed holds for the candidate barber to `expired` and records
  status events in the same transaction.
- **Any staff.** The service ranks eligible staff by occupied appointment count, sort
  order, then ID. Each insert attempt runs in a savepoint, so an SQL error rolls back
  that attempt and the outer transaction can retry or move to the next candidate.
- **In-flight duplicates.** The exclusion check can hit before the tenant-scoped
  idempotency index. A second request could therefore lose to its own first request.
  The service looks up the key again after a lost insert and replays the committed
  booking if found. It also rechecks when the availability read sees a booking
  that committed after the initial key lookup.
- **Timezones and daylight saving.** The slot engine interprets work hours and the grid
  in the shop's local time and measures service duration in elapsed minutes. The
  spring-forward gap yields no starts and the fall-back hour can yield two starts
  with the same wall-clock time. PostgreSQL compares the resulting instants, including
  intervals crossing an offset change. [DST tests](../src/server/modules/availability/slots.test.ts)
  cover both transitions.
- **Invalid time and contention.** Past starts, insufficient notice, dates too far ahead,
  starts off the grid, time off, and intervals outside working hours or across a break
  return `VALIDATION` (HTTP 422). A valid time already occupied returns `SLOT_TAKEN`
  (HTTP 409). The booking UI can explain the conflict, refresh availability, and
  offer nearby times.

## How it is tested

The [SQL-level tests](../tests/integration/appointments-schema.test.ts) write directly to
PostgreSQL and check partial overlaps, adjacency, different staff and status transitions.
The [slot-engine parity tests](../tests/integration/appointments-slot-engine.test.ts)
compare database acceptance and engine availability across appointment statuses, including
the intentionally different behavior for an elapsed hold before the sweep.

The [concurrency suite](../tests/integration/concurrency/booking.test.ts) calls the booking
service against PostgreSQL 16. The [parallel helper](../tests/helpers/parallel.ts) uses a
barrier to release requests together and a seeded shuffle to vary submission order. Failed
rounds report the seed. Every round checks that rejected booking requests return
`SLOT_TAKEN` and queries PostgreSQL directly for overlapping occupying rows. Each
scenario also checks its own expected outcome:

| Scenario                                                | Expected outcome                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------- |
| One barber, one time                                    | One winner                                                            |
| Partial overlaps, 60-minute service on a 30-minute grid | Two winners with non-overlapping appointments                         |
| Any of four barbers                                     | One winner per barber                                                 |
| Cancellation racing a replacement                       | Zero or one replacement, depending on timing                          |
| Same key on concurrent requests                         | One row and one shared reference                                      |
| Two shops at the same time                              | One winner in each shop                                               |
| Elapsed and live holds                                  | The elapsed hold is swept and rebooked. The live hold keeps its slot. |

`CONCURRENCY_ROUNDS` defaults to 20 and accepts integers of at least 20. The suite sends
20 booking requests per round, with at most 10 database transactions active from the
[application pool](../src/server/db/connection.ts) at once. Additional requests queue.
It records the change in the deadlock counter from `pg_stat_database` and counts booking
retries. The [local PostgreSQL configuration](../docker-compose.yml) sets
`deadlock_timeout=100ms` to speed up deadlock detection during testing.

The full integration suite passed 20 consecutive runs with 326 tests each. A separate
verbose measurement covered all seven scenarios at 20 rounds per scenario with zero
database deadlocks and zero booking retries. The first version of the harness exposed a
testing pitfall of its own. Cleanup tried to delete appointments before their status events,
triggering a foreign-key error in the first round. An `it.fails` wrapper hid that error.
Cleanup now deletes the dependent records first, and each scenario has a regular test.
When a test is expected to fail, verify the failure reason. Details (both in Thai): [verification results](handoff/reports/DEV-009-fix1.md) and
[harness repair notes](handoff/tasks/DEV-009-fix1.md).

Run the suite against a migrated development database. Integration tests truncate its data.
Run the seed command after the suite finishes to restore demo data.

```sh
pnpm test:integration
pnpm seed
```

## Trade-offs and limits

The database invariant depends on PostgreSQL and `btree_gist`. If a future database lacks
exclusion constraints, a per-staff transaction lock is a fallback if every writer takes it
before checking and writing. Elapsed holds depend on a sweep to release the indexed interval.
Appointments have no buffer between them. Raw exclusion errors are translated in the shared
mapper, while the normal online overlap path handles the empty insert result.

The state machine already models `expired → confirmed` and the constraint will check an
update back to an occupying status. The late-payment workflow that would perform this
transition is planned for the payment milestone. The concurrency measurements cover
PostgreSQL 16 and the pool sizes above. Very high contention for one barber remains
unmeasured. [Late-payment design](adr/0007-deposit-hold-and-payment-idempotency.md)
