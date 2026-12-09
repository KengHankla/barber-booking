# Barber Booking

Multi-tenant booking SaaS for hair and beauty salons. Each shop gets a public booking page and a
dashboard for its owner and staff. The UI is in Thai; code and docs for developers are in English.

Status: milestone M1 (tenants, auth, roles, tenant isolation). Booking, availability, email and
payments follow in M2-M5 (see `docs/tasks.md`).

## Stack

- Next.js 16 (App Router), React 19, TypeScript (strict)
- PostgreSQL 16 with row-level security, Drizzle ORM, postgres.js
- next-auth 4 (Credentials + JWT), argon2id password hashes
- Zod, pino, Vitest, ESLint, Prettier
- Docker Compose for local Postgres and Mailpit

## Prerequisites

- Node.js 22.12 or newer (CI uses 24)
- pnpm 9 (`corepack enable` picks the version from `package.json`)
- Docker with Compose

## Setup

```bash
# 1. Environment: copy the template and replace every <...> value.
#    Generate secrets with: openssl rand -hex 32
cp .env.example .env

# 2. Start PostgreSQL 16 and Mailpit
# Existing setups: rerun this once to apply deadlock_timeout=100ms for local concurrency tests.
docker compose up -d

# 3. Install dependencies
pnpm install

# 4. Create a clean database with all migrations
pnpm db:reset          # local only; use `pnpm db:migrate` to migrate without dropping data

# 5. Load the demo shops and accounts (safe to run again)
pnpm seed

# 6. Run the app
pnpm dev               # http://localhost:3000
```

Mailpit's inbox is at http://localhost:8025 (emails are sent from M4 on).

Note: `pnpm build` (and the first `pnpm dev` render) needs internet access. The IBM Plex Sans
Thai font is loaded with `next/font/google`, which downloads it from Google Fonts at build time
and then serves it from this app. Offline builds fail until the font is switched to
`next/font/local`.

## Demo accounts

Created by `pnpm seed`. These passwords are public demo values for local or demo databases only.
Never reuse them anywhere else. Forgotten your changes? `pnpm db:reset && pnpm seed`.

| Shop                            | Time zone        | Role  | Email                        | Password          |
| ------------------------------- | ---------------- | ----- | ---------------------------- | ----------------- |
| ร้านสวยใจ (`/suaijai`)           | Asia/Bangkok     | Owner | `owner@suaijai.example.com`  | `demo-owner-pass` |
| ร้านสวยใจ (`/suaijai`)           | Asia/Bangkok     | Staff | `staff@suaijai.example.com`  | `demo-staff-pass` |
| Kiwi Cuts Barber (`/kiwi-cuts`) | Pacific/Auckland | Owner | `owner@kiwicuts.example.com` | `demo-owner-pass` |
| Kiwi Cuts Barber (`/kiwi-cuts`) | Pacific/Auckland | Staff | `staff@kiwicuts.example.com` | `demo-staff-pass` |

Log in at http://localhost:3000/login. Owners see the team page (`/app/{shop}/members`), where
they can create invitation links, and manage services (`/services`), providers including ones
without a login (`/staff`), weekly hours and breaks per provider (`/hours`) and days off
(`/time-off`); staff see only their own appointments area. The seeded M2 catalog includes
haircuts, coloring, wash and blow-dry, hair spa, and one closed service. Providers have different
capabilities, split shifts, lunch breaks, a shop holiday, and provider leave. Open the public
availability demos at [ร้านสวยใจ](http://localhost:3000/suaijai) and [Kiwi Cuts](http://localhost:3000/kiwi-cuts). You can also create a new shop at
`/signup`.

## Scripts

| Command                             | What it does                                                                      |
| ----------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm dev`                          | Development server                                                                |
| `pnpm build` / `pnpm start`         | Production build / server                                                         |
| `pnpm lint`                         | ESLint, including the layer import rules                                          |
| `pnpm typecheck`                    | TypeScript, no emit                                                               |
| `pnpm format` / `pnpm format:check` | Prettier                                                                          |
| `pnpm test`                         | Unit tests                                                                        |
| `pnpm test:integration`             | Integration tests against the Postgres in `.env` (migrates first, truncates data) |
| `pnpm db:generate`                  | Generate a migration from the Drizzle schema                                      |
| `pnpm db:migrate`                   | Apply pending migrations (idempotent)                                             |
| `pnpm db:reset`                     | Drop and recreate the local database (refuses non-local hosts)                    |
| `pnpm seed`                         | Idempotent demo data                                                              |

Integration tests use the same database as `pnpm dev` and delete its data. Run `pnpm seed`
again afterwards.

## Environment variables

See `.env.example`. Required: `DATABASE_URL` (role `app_rw`), `DATABASE_SYSTEM_URL` (table
owner), `AUTH_SECRET`, `LINK_SECRET` (both at least 32 characters). Optional: `NEXTAUTH_URL`
(public URL, required in production outside Vercel), `TRUST_PROXY`, `LOG_LEVEL`, `BOOKING_*`. The app refuses
to start with a message naming any invalid variable.

`TRUST_PROXY` decides where the client IP for rate limits comes from: `none` (default, trust no
header; per-IP limits are skipped and only the per-account login limit applies), `vercel` (use
the headers Vercel sets), or `hops:N` (behind N reverse proxies that append to
X-Forwarded-For). Set it in production, otherwise login and signup lose their per-IP limits.

Booking time policy is one set of values for the whole system (no per-shop settings in the MVP).
All optional; an out-of-range value stops the app from starting:

| Variable                        | Default | Allowed               | Meaning                                        |
| ------------------------------- | ------- | --------------------- | ---------------------------------------------- |
| `BOOKING_HOLD_MINUTES`          | 10      | 1-60                  | How long an unpaid deposit hold keeps a slot   |
| `BOOKING_REMINDER_HOURS_BEFORE` | 24      | 1-168                 | Reminder email before the appointment          |
| `BOOKING_CANCEL_DEADLINE_HOURS` | 24      | 0-168                 | Free cancellation until this many hours before |
| `BOOKING_MIN_NOTICE_MINUTES`    | 120     | 0-10080               | Earliest online booking from now               |
| `BOOKING_MAX_ADVANCE_DAYS`      | 60      | 1-365                 | Latest online booking date                     |
| `BOOKING_SLOT_STEP_MINUTES`     | 30      | 5, 10, 15, 20, 30, 60 | Slot grid, counted from local midnight         |

The code reads them only through `getBookingPolicy(tenantId)` in
`src/server/config/booking-policy.ts`; the slot engine receives the policy as a parameter.

## How tenant isolation works

- Every business table has `tenant_id`, row-level security and composite foreign keys.
- The app connects as `app_rw` (no `BYPASSRLS`); `withTenant()` sets `app.tenant_id` for one
  transaction, so a query that forgets its `WHERE tenant_id` sees nothing instead of leaking.
- Dashboard URLs carry the shop slug (`/app/{slug}`); membership and role are loaded from the
  database on every request. Another shop's slug answers 404.
- Every dashboard Server Action goes through `tenantAction()` and is listed in a registry. An
  integration test calls each one as anonymous (401), as a member of another shop (404) and with
  a role that lacks the permission (403), and fails when a new endpoint is not covered.

Design docs: `docs/architecture.md`, `docs/schema.md`, `docs/adr/`.

## How double booking is prevented

PostgreSQL enforces that occupying appointments for the same barber cannot overlap.
See the [booking concurrency guide](docs/booking-concurrency.md) for the constraint,
how the booking flow handles contention, and the integration test results.

## Project layout

```
src/app/            routes: (auth) signup/login/invite, app/[tenantSlug] dashboard, api
src/server/auth/    Auth.js config, session, RBAC policy, tenant context, tenantAction
src/server/modules/ business modules (tenants, memberships, auth rate limit)
src/server/config/  booking time policy (from BOOKING_* env)
src/server/db/      Drizzle schema, clients, withTenant, seed
src/lib/            env, errors, signed links, ids, logger, time
drizzle/            SQL migrations (generated + custom RLS)
tests/              integration tests (real Postgres) and test helpers
```
