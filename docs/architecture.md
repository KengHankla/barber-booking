# Architecture

เอกสารนี้ต่อยอดจาก `product-vision.md`, `backlog.md`, `mvp-scope.md` และ `decisions.md` (การตัดสินใจของเจ้าของมีผลเหนือสมมติฐานอื่น: รอบที่ 1 จองต่อพนักงาน, ร้านเสริมสวย/ตัดผม, หลาย timezone, UI ไทย + README อังกฤษ; รอบที่ 2 ชุบนัดที่ชำระหลังหมด hold ถ้า slot ว่าง, ค่าเวลาเป็นค่ากลางทั้งระบบ, Staff จัดการเฉพาะนัดของตัวเอง, แสดงปี พ.ศ., ช่างไม่มีบัญชี login ได้, live demo บน Vercel, ลืมรหัสผ่าน/ยืนยันอีเมลเป็น Later; รอบที่ 3 Staff สร้างนัด walk-in/โทรได้เฉพาะของตัวเอง, ยกเลิกก่อนเส้นตายคืนมัดจำเต็ม หลังเส้นตายไม่คืน, ปุ่ม "บันทึกว่าคืนเงินแล้ว" ของ Owner อยู่ใน MVP, ชื่อค่า config ตามหัวข้อ 10.1; รอบที่ 4 Staff ไม่เห็นนัดของช่างคนอื่น, นัดที่ร้านสร้างไม่มีมัดจำ/confirmed ทันที/ไม่ติด `minNoticeMinutes`/`maxAdvanceDays`, ร้านยกเลิกคืนมัดจำเต็มเสมอ, มัดจำเข้าหลังยกเลิกหรือหลังเวลาเริ่มไม่ชุบนัด, อีเมลลูกค้าไม่บังคับในนัดที่ร้านสร้าง; รอบที่ 5 จองออนไลน์บังคับอีเมล เบอร์ไม่บังคับ, ยกเลิกตรงเส้นตายพอดีนับเป็นก่อนเส้นตาย (`now <= deadline`), Staff ไม่เห็นยอดมัดจำ, นัดที่ร้านสร้างย้อนหลังไม่ได้)

รายละเอียดเชิงลึกอยู่ที่: `schema.md` (ฐานข้อมูล), `adr/` (เหตุผลการตัดสินใจ), `tasks.md` (แตกงาน)

## 1. หลักการออกแบบ

1. **Modular monolith** เดียว (Next.js + worker process ในรีโพเดียวกัน) ไม่แยก microservice เพราะทำคนเดียวและไม่มีความจำเป็นด้าน scale
2. **ให้ฐานข้อมูลเป็นด่านสุดท้ายของความถูกต้อง**: กันจองซ้ำด้วย exclusion constraint, กัน tenant รั่วด้วย Row-Level Security (RLS) โค้ดแอปตรวจซ้ำอีกชั้นเพื่อ UX ที่ดี แต่ไม่พึ่งอย่างเดียว
3. **PostgreSQL ตัวเดียวทำทุกอย่าง**: ข้อมูลหลัก, คิวงาน (outbox), rate limit ไม่ต้องมี Redis
4. **Logic สำคัญเป็น pure function** (คำนวณ slot, state machine ของนัด, policy สิทธิ์) แยกจาก I/O เพื่อ unit test ง่าย
5. **เวลาปัจจุบันฉีดผ่าน `Clock`** ไม่เรียก `Date.now()` ตรงๆ ในโค้ด domain เพื่อให้ทดสอบ hold/reminder/DST ได้

## 2. ภาพรวมระบบ

```mermaid
flowchart LR
  subgraph Clients
    C[ลูกค้า guest<br/>มือถือ/เว็บ]
    O[Owner / Staff<br/>Dashboard]
  end

  subgraph Next["Next.js (App Router)"]
    PUB["Public pages<br/>/{slug}, /b/{token}"]
    DASH["Dashboard<br/>/app/{slug}/..."]
    API["Route Handlers<br/>/api/public/*, /api/webhooks/*, /api/cron/tick"]
    SA[Server Actions<br/>ฝั่ง dashboard]
    SVC["Service layer<br/>(modules/*)"]
    PUB --> API
    DASH --> SA
    API --> SVC
    SA --> SVC
  end

  subgraph Worker["Worker process (local/docker)<br/>หรือ scheduler ภายนอกเรียก /api/cron/tick (Vercel)"]
    TICK["tick(): claim notifications<br/>+ expire holds"]
  end

  subgraph PG["PostgreSQL 16"]
    APPDB[("ข้อมูลหลัก + RLS<br/>exclusion constraint")]
    OUTBOX[("notifications<br/>(outbox / queue)")]
  end

  EMAIL[(Email provider<br/>SMTP / Mailpit / Resend)]
  PAY[(Payment provider<br/>fake / Stripe test)]

  C --> PUB
  O --> DASH
  SVC -- "role app_rw + SET LOCAL app.tenant_id" --> APPDB
  SVC -- "enqueue ใน tx เดียวกัน" --> OUTBOX
  TICK -- "FOR UPDATE SKIP LOCKED" --> OUTBOX
  TICK --> EMAIL
  PAY -- webhook --> API
  SVC -- สร้าง payment intent --> PAY
```

## 3. การแบ่งชั้นและโมดูล

### UI library สำหรับหลังบ้าน

หน้า `/app/*` และหน้า auth (`/login`, `/signup`, `/invite/[token]`) ใช้ Ant Design 6 โดย theme สร้างจาก design tokens ใน `src/styles/antd-theme.ts` และโหลด font ผ่าน `next/font` ที่ root layout ส่วนหน้าจองสาธารณะ `/{slug}` ไม่ import antd, dayjs หรือ provider เพื่อคุม bundle มือถือ (ADR-0008)

ติดตั้ง `AdminProviders` เฉพาะ `src/app/app/layout.tsx` และ `src/app/(auth)/layout.tsx` ภายในใช้ `AntdRegistry` จาก `@ant-design/nextjs-registry` เพื่อเก็บ CSS-in-JS ระหว่าง SSR/streaming และส่ง style ก่อน markup ที่ใช้ style; ห้ามย้าย provider ไป root layout ส่วน theme ใช้ `ConfigProvider` กับ locale `th_TH` และ `App` context สำหรับ modal/message

DatePicker ใช้ได้เฉพาะ wrapper ใน `src/components/admin/date/`; ค่าที่ส่งกลับเป็น `LocalDate` Gregorian และข้อความที่เห็นใช้ `src/lib/time.ts` เพื่อแสดงปี พ.ศ. ห้ามเรียก `dayjs.format()` เพื่อแสดงวันที่ผู้ใช้เห็น

```
UI (app/**, RSC + client components)
  │  ห้าม import db / service ภายใน module โดยตรงนอกจาก entry point
Entry points: Server Action, Route Handler          ← Zod validate input, authn, สร้าง TenantContext
  │
Service (server/modules/<name>/service.ts)          ← business rule, transaction, เรียก policy
  │         │
Policy (pure)   Repo/query (Drizzle)                ← เข้าถึง DB ผ่าน tx ที่ผูก tenant แล้วเท่านั้น
  │
Domain pure (slots.ts, appointment-state.ts, time.ts)  ← ไม่มี I/O
Adapters (email, payment, clock)                    ← interface + implementation สลับได้
```

กฎ dependency (บังคับด้วย ESLint `no-restricted-imports`):
- `app/**` เรียกได้เฉพาะ `server/modules/*/service` และ schema ของ Zod รวมถึง helper ของ entry point ใน `server/auth/{session,tenant-context,tenant-action,policy}` (สร้าง context/ตรวจสิทธิ์เพื่อเลือกสิ่งที่จะ render); route ของ Auth.js import `server/auth/config` ได้เพิ่ม
- เฉพาะ `server/modules/**` และ `server/jobs/**` import `server/db` ได้
- `server/db/system.ts` (client ที่ข้าม RLS) import ได้เฉพาะ allowlist: `server/auth/**`, `server/modules/tenants/lookup.ts`, `server/modules/tenants/registration.ts` (สมัครร้าน: ยังไม่มี tenant context และ `app_rw` ไม่มี INSERT บน tenants/users), `server/modules/memberships/acceptance.ts` (รับคำเชิญ: link คือ credential, ไม่มี tenant context), `server/modules/auth/rate-limit.ts` (ตาราง SYS), `server/jobs/**`, webhook handler; ไฟล์ใน allowlist ต้องเล็กและทำเฉพาะงานนั้น การเพิ่มไฟล์ต้องผ่าน review ของ dev-lead และมี case ใน `tests/unit/import-boundaries.test.ts`

| โมดูล | หน้าที่ | Story |
|---|---|---|
| `tenants` | สมัครร้าน, slug, ชื่อร้าน, timezone (ค่านโยบายเวลาไม่อยู่ที่นี่ ดูหัวข้อ 10.1) | US-01, US-09 |
| `auth` | Auth.js, password, rate limit, signed link | US-02 |
| `memberships` | invitation, role, สมาชิกร้าน | US-03 |
| `catalog` | services, staff, staff_services | US-05, US-06 |
| `schedule` | working hours, breaks, time off | US-07, US-08 |
| `availability` | คำนวณ slot (pure) + โหลดข้อมูล | US-10 |
| `appointments` | จอง, state machine, ยกเลิก, dashboard query | US-11-14 |
| `notifications` | outbox, template, worker handler | US-15 |
| `payments` | provider interface, webhook, hold | US-16 |
| `reports` | query รายงาน | US-17 |

### API contract (ระดับ route)

| Method + Path | ใคร | หมายเหตุ |
|---|---|---|
| `GET /api/public/{slug}/availability?serviceId&staffId?&date` | สาธารณะ | 200: `{ tenantTimezone, date, slots: [{ startsAt, endsAt, staffId? }], nextAvailableDate }` (`startsAt`/`endsAt` เป็น ISO UTC; ส่ง `staffId` เฉพาะเมื่อระบุช่าง), rate limit 60 ครั้ง/นาที/IP; 400 query ไม่ถูกต้อง, 404 ร้าน/บริการ/ช่างไม่พบ, 429 พร้อม `Retry-After`; `Cache-Control: no-store` |
| `POST /api/public/{slug}/appointments` | สาธารณะ | JSON สูงสุด 16 KiB มี `customerName`, `customerEmail`, `customerPhone?` (รูปแบบสากล), `serviceId`, `staffId` (ID หรือ `any`), `startsAt` (ISO 8601 พร้อม offset), `customerTimezone`, `idempotencyKey`; 201: `{ referenceCode, startsAt, endsAt, tenantTimezone, serviceName, staffName, manageLink }` โดยเวลาเป็น ISO UTC และ key ซ้ำในร้านเดิมคืนนัดเดิม; 400 JSON/input ผิด, 404 ร้าน/บริการ/ช่างไม่พบ, 409 `SLOT_TAKEN`, 422 ผิดกฎเวลา, 429 พร้อม `Retry-After` (10 ครั้ง/นาที/IP+slug), 500 ข้อผิดพลาดภายใน; `Cache-Control: no-store` |
| `GET/POST /b/{token}` (page + action) | ลูกค้า | ดู/ยกเลิกนัดด้วย signed link |
| `POST /api/webhooks/payments/{provider}` | provider | ตรวจ signature, idempotent ด้วย `payment_events` |
| `GET/POST /api/cron/tick` | scheduler | ต้องมี header `Authorization: Bearer {CRON_SECRET}` (ไม่รับ secret ใน query string); รับทั้ง GET (รูปแบบของ Vercel Cron) และ POST (scheduler ภายนอก); เรียก `tick()` เดียวกับ worker; ADR-0005 |
| Server Actions ใต้ `/app/{slug}/*` | Owner/Staff | ทุก action ผ่าน wrapper `tenantAction({ permission })` |

รูปแบบ error เดียวทั้งระบบ: `{ code, message, fields? }` โดย `code` มาจาก `AppError` เช่น `SLOT_TAKEN`, `FORBIDDEN`, `NOT_FOUND`, `VALIDATION`, `RATE_LIMITED`; ข้อความ UI ภาษาไทยอยู่ใน `i18n/th.ts` (ใช้ dictionary เรียบง่าย ไม่ใช้ i18n library เพราะ i18n อยู่ใน Later)

## 4. โครงสร้างโฟลเดอร์ที่เสนอ

```
/
├─ docs/                      requirement, schema, adr, tasks
├─ drizzle/                   migration (generated + custom .sql สำหรับ RLS/exclusion)
├─ src/
│  ├─ app/
│  │  ├─ (auth)/              login, signup, invite/[token]
│  │  ├─ app/[tenantSlug]/    dashboard: calendar, appointments, services, staff,
│  │  │                       settings, reports, jobs (failed)
│  │  ├─ [slug]/              หน้าจองสาธารณะ
│  │  ├─ b/[token]/           ลูกค้าดู/ยกเลิกนัด
│  │  └─ api/                 public, webhooks, cron, auth/[...nextauth]
│  ├─ server/
│  │  ├─ db/                  schema/*.ts, client.ts (app_rw), system.ts, tenant.ts (withTenant)
│  │  ├─ auth/                config, password (argon2), session helper, policy.ts (RBAC)
│  │  ├─ modules/<name>/      service.ts, queries.ts, schema.ts (Zod), *.test.ts
│  │  ├─ adapters/            email/, payment/, clock.ts
│  │  ├─ config/              booking-policy.ts (ค่านโยบายเวลากลาง, หัวข้อ 10.1)
│  │  └─ jobs/                tick.ts, notification-worker.ts, expire-holds.ts
│  ├─ lib/                    time.ts (Luxon wrapper), links.ts (HMAC), errors.ts, ids.ts
│  ├─ emails/                 template ภาษาไทย (ฟังก์ชัน TS ธรรมดา)
│  └─ i18n/th.ts
├─ worker/index.ts            entry ของ worker process (loop เรียก tick)
├─ tests/                     integration/ (Postgres จริง), e2e/ (Playwright)
├─ docker-compose.yml         postgres, mailpit
└─ README.md                  อังกฤษ
```

URL หมายเหตุ: dashboard อยู่ใต้ `/app/{tenantSlug}` โดย slug เป็นส่วนของ path (ไม่ซ่อนใน session) เพื่อให้การเลือก tenant ชัดเจน, เปิดหลายร้านได้, และตรวจสิทธิ์ทุก request ต่อ slug นั้นเสมอ slug สงวน: `app, api, b, login, signup, invite, admin, _next, static, assets, health, www` ฯลฯ (เก็บเป็นค่าคงที่เดียว + test)

## 5. Multi-tenancy

เลือก **shared database, shared schema, `tenant_id` ทุกตาราง + RLS + tenant-scoped transaction** (ADR-0003)

### การแยกข้อมูล 3 ชั้น

1. **Tenant context ที่ entry point**: dashboard หา tenant จาก `{tenantSlug}` แล้วตรวจ membership ของ user ใน tenant นั้น (ไม่ใช่เชื่อ tenant id จาก client); public หา tenant จาก `{slug}`; customer link หา tenant จากแถว appointment ที่ verify signature แล้ว ผลลัพธ์คือ `TenantContext { tenantId, userId?, role?, staffId? }`
2. **ฟังก์ชัน `withTenant(ctx, fn)`** เป็นทางเดียวที่ service เข้าถึงข้อมูลธุรกิจ: เปิด transaction แล้วรัน `select set_config('app.tenant_id', $1, true)` (ค่ามีผลเฉพาะ transaction, ปลอดภัยกับ connection pool และ pgbouncer แบบ transaction mode) ก่อนเรียก `fn(tx)`
3. **RLS ใน PostgreSQL**: ทุกตารางที่มี `tenant_id` เปิด RLS ด้วย policy `tenant_id = current_setting('app.tenant_id', true)::uuid` (ทั้ง USING และ WITH CHECK) แอปเชื่อมต่อด้วย role `app_rw` ที่ไม่ใช่ owner และไม่มี BYPASSRLS ดังนั้นถ้า dev ลืมใส่ `WHERE tenant_id` ผลคือเห็น 0 แถว ไม่ใช่ข้อมูลรั่ว ถ้าไม่ตั้ง context เลย policy ให้ค่า NULL = ไม่เห็นอะไร (fail closed)

บวก **composite FK** `(tenant_id, x_id)` ทุก FK ข้ามตาราง ทำให้ฐานข้อมูลปฏิเสธนัดที่ชี้ staff/service ของอีกร้าน แม้โค้ดผิด

### Client ที่ข้าม RLS (`system.ts`)
ใช้ role เจ้าของตาราง (ไม่ FORCE RLS) สำหรับงานที่ไม่มีบริบท tenant เท่านั้น: login (หา user ตามอีเมล), resolve slug → tenant, ตรวจ membership, webhook, worker สแกนข้าม tenant, rate limit มี allowlist import ตามข้อ 3 และงานเหล่านี้เมื่อได้ `tenantId` แล้วต้องเข้าข้อมูลธุรกิจผ่าน `withTenant` ต่อ

### การทดสอบ (เกณฑ์ M1)
- **Guard test**: query `information_schema` หาทุกตารางที่มีคอลัมน์ `tenant_id` แล้ว assert ว่า `relrowsecurity = true` และมี policy (ตารางใหม่ที่ลืม RLS = CI แดง)
- **DB isolation test**: seed 2 ร้าน, ตั้ง context ร้าน A, `SELECT/UPDATE/DELETE` ทุกตารางต้องไม่เห็น/แตะข้อมูลร้าน B
- **Endpoint matrix test**: `tenantAction`/route wrapper ลงทะเบียน endpoint ใน registry; test วนทุกรายการ: ไม่ login = 401, login ร้าน A เรียก resource ร้าน B = 404 (ไม่ใช้ 403 เพื่อไม่เปิดเผยว่ามีอยู่), role ไม่พอ = 403, และสำหรับ endpoint ที่รับ appointment id (ทั้งอ่านและเขียน): Staff A เรียกนัดของ Staff B ในร้านเดียวกัน = 404; สำหรับ endpoint ที่คืนรายการนัด (รายการ/ปฏิทิน/ตัวกรอง): ผลของ Staff A ไม่มีนัดของ Staff B หรือของช่างที่ไม่มีบัญชีเลย (decisions.md รอบที่ 4); สำหรับ endpoint ที่รับ `staffId` ใน input (สร้างนัด walk-in/โทร): Staff A ส่ง `staffId` ของ Staff B หรือของช่างที่ไม่มีบัญชี = 403 และไม่มีแถวใดถูกสร้าง (ชั้นนี้ไม่มี RLS ช่วย จึงต้องมี test ครอบทุก endpoint ดูหัวข้อ 6)

### Threat model แบบย่อ (tenant isolation และ authz)

| ภัยคุกคาม | การป้องกัน |
|---|---|
| IDOR: แก้ id ใน URL/body ไปยังข้อมูลร้านอื่น | RLS + composite FK + endpoint matrix test; คืน 404 |
| IDOR ภายในร้าน: Staff แก้ appointment id ไปยังนัดของ Staff คนอื่น | service/query กรอง `staff_id = ctx.staffId` ทุกครั้งที่ role เป็น staff (โหลดนัดด้วยเงื่อนไขนี้ ไม่ใช่โหลดแล้วค่อยตรวจ); matrix test กรณี "Staff อื่นในร้านเดียวกัน = 404" |
| Staff สร้างนัดในชื่อช่างคนอื่น (แก้ `staffId` ใน body) | service บังคับ `staffId = ctx.staffId` เมื่อ role เป็น staff ก่อนเรียก `bookAppointment` (ไม่เชื่อค่าจาก UI); matrix test กรณี "Staff ส่ง staffId ของคนอื่น = 403 ไม่มีแถวใหม่" |
| Staff ยกระดับสิทธิ์ (เรียก action ของ Owner) | `tenantAction({permission})` ตรวจจาก role ใน DB ทุก request, ไม่เชื่อ role ใน JWT |
| Role ถูกเพิกถอนแล้ว session เดิมยังใช้ได้ | JWT เก็บแค่ `userId`; membership/role โหลดจาก DB ต่อ request |
| ลิงก์ลูกค้า/ลิงก์เชิญถูกเดา | HMAC-SHA256 signed link + uuid ไม่เรียงลำดับ + compare แบบ constant-time + หมดอายุ/เพิ่ม `link_version` เพื่อเพิกถอน (ADR-0006) |
| Brute-force login / spam จอง | rate limit ตาราง `rate_limits` (ต่อ IP+อีเมล, ต่อ IP+slug) |
| Enumeration ของอีเมลที่สมัครแล้ว | login คืนข้อความเดียวกันเสมอ |
| Webhook ปลอม / ซ้ำ | ตรวจ signature + `payment_events` unique(provider, event_id) |
| Cron endpoint ถูกเรียกจากภายนอก | `CRON_SECRET` ใน header เท่านั้น (constant-time compare, ไม่มีค่า = endpoint ปิด 503); `tick()` idempotent และมี time budget ต่อรอบ ดังนั้นแม้ secret รั่ว ผลคือถูกเรียกถี่ขึ้น ไม่ใช่ข้อมูลรั่ว |
| ข้อมูลส่วนบุคคลของลูกค้ารั่วผ่านหน้าสาธารณะ | หน้า public คืน slot/ชื่อบริการ/ชื่อพนักงานเท่านั้น ไม่คืนข้อมูลนัดคนอื่น |
| password_hash รั่วผ่าน query ผิด | `app_rw` ไม่มี column privilege บน `users.password_hash` |

ความเสี่ยงที่ยอมรับ: system client มีสิทธิ์สูง ลดด้วย allowlist import และ code review

## 6. RBAC

บทบาท: `owner`, `staff` (ต่อ membership, ผู้ใช้หนึ่งคนเป็นสมาชิกได้หลายร้าน) ไม่มี super-admin ใน MVP

Policy เป็น pure function ในไฟล์เดียว `server/auth/policy.ts`: `can(ctx, action, resource?) → boolean`

| Action | Owner | Staff |
|---|---|---|
| จัดการ settings/services/staff/schedule/time off | ใช่ | ไม่ |
| เชิญ/เปลี่ยน role/ลบสมาชิก | ใช่ | ไม่ |
| ดูนัด | ทั้งร้าน | เฉพาะ `appointment.staff_id = ctx.staffId` |
| เปลี่ยนสถานะนัด | ทั้งร้าน | เฉพาะของตัวเอง |
| สร้างนัด phone/walk-in | ให้ใครก็ได้ | ให้ตัวเองเท่านั้น |
| ดูรายงาน, หน้า failed jobs, ยอดเงินมัดจำ | ใช่ | ไม่ (เห็นแค่ว่านัดมีมัดจำ ดูด้านล่าง) |
| บันทึกว่าคืนมัดจำแล้ว (`refund_required → refunded`) | ใช่ | ไม่ |
| ดูข้อมูลติดต่อลูกค้า | ใช่ | เฉพาะนัดของตัวเอง |

(ตัดสินใจแล้ว: decisions.md รอบที่ 2 Staff จัดการได้เฉพาะนัดของตัวเอง; รอบที่ 3 Staff สร้างนัด walk-in/โทรได้เฉพาะของตัวเอง Owner สร้างให้ช่างคนใดก็ได้ และปุ่มบันทึกคืนเงินเป็นของ Owner; รอบที่ 4 Staff ดูนัดของช่างคนอื่นไม่ได้ (ตอบ 404 ผ่าน `scopeAppointments`) ; รอบที่ 5 Staff ไม่เห็นยอดมัดจำ ตารางข้างบนตรงกับการตัดสินใจเหล่านี้ ไม่มีแถวใดเป็นสมมติฐาน) กฎเพิ่ม: ห้ามลบ/ลดระดับ Owner คนสุดท้ายของร้าน

**มัดจำในมุมมองของ Staff (decisions.md รอบที่ 5)**: query/DTO ของนัดฝั่ง dashboard เลือกฟิลด์ตาม role ที่ service ไม่ใช่ซ่อนใน UI: Owner ได้ยอดและสถานะ payment, Staff ได้แค่ `hasDeposit: boolean` (มี payment `succeeded`) ไม่มี `deposit_minor`, `amount_minor`, สถานะหรือเหตุผลการคืน; dialog ยกเลิกของ Staff ใช้ flag นี้แสดงว่า "ลูกค้าจะได้มัดจำคืนเต็ม เจ้าของร้านเป็นผู้คืน" โดยไม่แสดงยอด

**"นัดของตัวเอง" นิยามอย่างไร**: `ctx.staffId` resolve ต่อ request จาก `staff WHERE tenant_id = ctx.tenantId AND user_id = ctx.userId` (partial unique ทำให้ได้ไม่เกิน 1 แถว) แล้วเทียบกับ `appointment.staff_id`
- membership role `staff` ที่ยังไม่ถูกผูกกับแถว `staff` → `ctx.staffId = null` → เห็นนัด 0 รายการและสร้างนัดไม่ได้ (fail closed) หน้า dashboard แสดง "ยังไม่ได้ผูกกับผู้ให้บริการ ติดต่อ Owner"
- ช่างที่ไม่มีบัญชี login (`staff.user_id IS NULL`, decisions.md รอบที่ 2) เป็นผู้ให้บริการได้ตามปกติ แต่ไม่มีใครเป็น "เจ้าของ" นัดของเขาในฝั่ง Staff จึงมีแค่ Owner ที่จัดการนัดเหล่านั้น
- Owner ที่ให้บริการเองผูกกับแถว `staff` ได้เหมือนกัน แต่สิทธิ์ยังเป็นทั้งร้านตาม role

**ระดับการบังคับใช้**: RLS แยกข้อมูลระดับ tenant เท่านั้น ส่วนการแยก "Staff เห็นเฉพาะนัดของตัวเอง" บังคับใน service/query (ฟังก์ชัน `scopeAppointments(ctx)` จุดเดียวที่ทุก query ของนัดฝั่ง dashboard ต้องใช้) และพิสูจน์ด้วย matrix test (หัวข้อ 5) ไม่ทำ RLS ระดับ staff เพราะต้องเพิ่ม session setting ที่สอง (`app.staff_id`) และ policy แยกตาม role ซึ่งทำให้ worker/system path และ Owner path ซับซ้อนขึ้น ขณะที่ความเสียหายถ้าพลาดจำกัดอยู่ภายในร้านเดียว (ทบทวนอีกครั้งถ้าเพิ่ม role ใหม่)

การบังคับใช้: ทุก Server Action/route ของ dashboard ผ่าน `tenantAction({ permission, input: ZodSchema }, handler)` ซึ่ง (1) โหลด session (2) resolve tenant+membership (3) ตรวจ `can` (4) validate (5) ลงทะเบียนใน registry สำหรับ matrix test การกรองระดับแถว (Staff เห็นเฉพาะของตน) ทำใน service/query โดยรับ `ctx` เสมอ ไม่ใช่ใน UI

## 7. Auth

Auth.js (Credentials provider + JWT session; Credentials ใช้ database session ไม่ได้) รหัสผ่านใช้ argon2id JWT มีแค่ `userId` ส่วน membership/role โหลดจาก DB ต่อ request ลูกค้าไม่มีบัญชี ใช้ signed link ดู ADR-0006

ลืมรหัสผ่านและยืนยันอีเมลของ Owner อยู่ใน Later (decisions.md รอบที่ 2) MVP จึงไม่มีหน้าเหล่านี้; สำหรับ demo ถ้าลืมรหัสผ่านให้ `pnpm db:reset && pnpm seed` ใหม่

## 8. Booking flow และการกันจองซ้ำ

```mermaid
sequenceDiagram
  participant U as ลูกค้า
  participant A as POST /api/public/{slug}/appointments
  participant S as appointments.service
  participant DB as PostgreSQL
  U->>A: serviceId, staffId|any, startsAt(UTC), ข้อมูลลูกค้า, idempotencyKey
  A->>A: Zod validate + rate limit
  A->>S: bookAppointment(ctx, input)
  S->>DB: BEGIN; set_config(app.tenant_id)
  S->>DB: โหลด service/staff/hours (ใน tx) + BookingPolicy จาก config
  S->>S: ตรวจ slot ด้วย engine เดียวกับหน้า availability<br/>(เวลาทำการ พัก วันหยุด min notice)
  S->>DB: UPDATE hold ที่หมดอายุของ staff/ช่วงนั้นเป็น expired (lazy sweep)
  S->>DB: INSERT appointment (status confirmed หรือ pending_payment)
  alt exclusion violation 23P01
    DB-->>S: error
    S-->>U: 409 SLOT_TAKEN (+ ถ้า any ลอง staff คนถัดไป)
  else สำเร็จ
    S->>DB: INSERT status_event, notifications (confirm, reminder) [ใน tx เดียวกัน]
    S->>DB: COMMIT
    S-->>U: 201 reference_code + manage link
  end
```

ตรวจ slot ในแอปเพื่อ UX และกฎธุรกิจ (เวลาทำการ ฯลฯ) แต่ **ความถูกต้องของ "ไม่ชนกัน" ตัดสินที่ exclusion constraint** ไม่ต้องใช้ lock ในแอป (ADR-0002, schema.md หัวข้อ 4) เอกสารสำหรับสัมภาษณ์ตาม M3 คือ `docs/booking-concurrency.md` (ภาษาอังกฤษ, สร้างใน task T3.8)

**นัดที่ร้านสร้าง (`source='manual'`, walk-in/โทร, decisions.md รอบที่ 4)** ใช้ `bookAppointment` ตัวเดียวกัน ต่างกันเฉพาะ:
- ข้าม `minNoticeMinutes`/`maxAdvanceDays` แต่เวลาเริ่มต้องไม่ก่อน `now` (ย้อนหลังไม่ได้, decisions.md รอบที่ 5) แต่ยังต้องอยู่ในเวลาทำการ (ไม่ทับพัก/วันหยุด) และยังผ่าน exclusion constraint เหมือนนัดออนไลน์
- ไม่มีมัดจำแม้บริการมี `deposit_minor > 0`: เป็น `confirmed` ทันที ไม่สร้าง `payments` ไม่มี hold
- บังคับชื่อและเบอร์โทร อีเมลไม่บังคับ; ถ้าไม่มีอีเมล ไม่ enqueue notification ถึงลูกค้าเลย (ยืนยัน/เตือน/ยกเลิก) และไม่มีลิงก์จัดการนัด `b/{token}` (ลิงก์ส่งทางอีเมลเท่านั้น) ส่วนการแจ้งร้านยังเป็นตามปกติ

## 9. Background job

เลือก **transactional outbox ในตาราง `notifications` + worker ที่ claim ด้วย `FOR UPDATE SKIP LOCKED`** (ADR-0005) ไม่มี Redis/บริการภายนอก

- ตาราง `notifications` เป็นทั้งคิว บันทึกการส่ง และข้อมูลหน้า "งานที่ล้มเหลว"
- Enqueue ทำใน **transaction เดียวกับการเปลี่ยนข้อมูลธุรกิจ** (จองสำเร็จ = มี row ยืนยัน + reminder แน่นอน ไม่มี dual-write) notification ถึงลูกค้าสร้างเฉพาะเมื่อนัดมี `customer_email` (นัดที่ร้านสร้างอาจไม่มี, decisions.md รอบที่ 4) ตรวจจุดเดียวใน helper enqueue ฝั่งลูกค้า
- `dedupe_key` unique (เช่น `reminder:{appointmentId}`) ทำให้ reminder ไม่ซ้ำแม้ enqueue ซ้ำ
- `tick()` ทำ 2 อย่าง: (ก) claim notification ที่ `status='pending' AND next_attempt_at <= now()` ทีละ batch ส่งผ่าน `EmailProvider` แล้วอัปเดตผล (ล้มเหลว → `attempts+1`, backoff แบบ exponential + jitter, เกิน `max_attempts` → `failed`) (ข) sweep hold ที่หมดอายุ: `pending_payment` → `expired`
- ก่อนส่งทุกครั้ง handler **เช็คสถานะนัดปัจจุบัน** (นัด cancelled/expired → mark `canceled`, ไม่ส่ง) และตอนยกเลิกนัดก็ cancel notification ที่ pending ใน tx เดียวกัน (ป้องกัน 2 ชั้น)
- งาน `processing` ที่ค้างเกิน 5 นาที (worker ตาย) ถูกหยิบใหม่ได้ ความหมายการส่งคือ at-least-once; โอกาสซ้ำเหลือเฉพาะช่วง crash ระหว่างส่งสำเร็จกับบันทึกผล (ยอมรับ และส่ง `Message-ID` คงที่ต่อ notification)
- Local/docker: worker รันเป็น process แยก (`worker/index.ts` วน `tick()` ทุก ~5 วินาที)
- Vercel (live demo, decisions.md รอบที่ 2) ไม่มี long-running process: scheduler ภายนอกฟรี (cron-job.org) เรียก `/api/cron/tick` ทุก 1 นาทีด้วย `CRON_SECRET` + หลังจอง/ยกเลิก commit แล้ว เรียก `tick()` แบบ best-effort ผ่าน `after()` ของ Next.js เพื่อให้เมลยืนยันออกทันที (outbox ยังเป็นความจริง ถ้า `after()` พลาด cron รอบถัดไปเก็บให้) ส่วน hold ที่หมดอายุพึ่ง lazy sweep + availability ถือว่าว่างอยู่แล้ว cron เป็นแค่การเก็บกวาดสถานะ เหตุผลและทางเลือก (เทียบ Vercel Pro cron) ดู ADR-0005

## 10. เวลาและ timezone

รายละเอียดใน ADR-0004 สรุป:

- **Instant เก็บเป็น `timestamptz` (UTC)** เสมอ (`starts_at`, `ends_at`, `hold_expires_at`, ...)
- **เวลาทำการ/พักเป็น wall-clock ท้องถิ่น** เก็บเป็น `weekday` + `start_minute/end_minute` (นาทีนับจาก 00:00 ท้องถิ่น, 0-1440) วันหยุดเป็น `date` ท้องถิ่น แปลงเป็น instant ตอนคำนวณด้วย `tenants.timezone` (IANA, เช่น `Asia/Bangkok`) ดังนั้นเวลาทำการ "09:00" ยังเป็น 09:00 ท้องถิ่นหลังข้าม DST
- ใช้ Luxon ห่อใน `lib/time.ts` (`wallToUtc`, `localDayRangeUtc`, `formatInZone`) ไม่เรียก Luxon จากที่อื่น เพื่อสลับไป Temporal ได้
- กฎ DST: เวลาท้องถิ่นที่ไม่มีอยู่จริง (spring forward) เลื่อนไปข้างหน้า; เวลาที่กำกวม (fall back) ใช้ครั้งแรก; วันที่มี 23/25 ชั่วโมงต้องได้ slot ถูก (มี test)
- **ลูกค้าเห็นเวลาตามโซนของร้าน** พร้อมชื่อโซน (เช่น `10:00 (Asia/Bangkok, UTC+7)`) และ hint เวลาท้องถิ่นของลูกค้าจาก `Intl` ของ browser เป็นข้อมูลเสริม; API คืน/รับ ISO UTC เสมอ
- รายงานนับ "วัน" ตาม timezone ของร้าน (`starts_at AT TIME ZONE tenant.timezone`)
- **ปีในหน้าจอเป็น พ.ศ.** (decisions.md รอบที่ 2) ใช้ locale `th-TH-u-ca-buddhist` ระบุ calendar ชัดเจน (ไม่พึ่ง default ของ runtime) เป็นค่าคงที่จุดเดียวใน `lib/time.ts` (`formatInZone`) ใช้กับ UI, อีเมล และรายงาน; **พ.ศ. เป็นเรื่องการแสดงผลเท่านั้น** ข้อมูลใน DB, API, URL query (`?date=2026-12-01`), log และ README เป็น ISO-8601 ค.ศ. เสมอ ห้ามบวก/ลบ 543 เองที่ใดในโค้ด; การเลือกวันที่ใช้ date picker ที่คืนค่า ISO ไม่ให้พิมพ์ปีเป็นข้อความอิสระ (กันการตีความ 2569 เป็น ค.ศ.)
- ขอบเขต MVP: กะทำงานต้องอยู่ภายในวันเดียว (end ≤ 24:00) ไม่รองรับกะข้ามเที่ยงคืนแบบแถวเดียว (ใช้ 2 แถวได้); นัดที่ช่วงเวลา "ข้ามเที่ยงคืนตาม UTC" รองรับเต็มที่

### 10.1 ค่านโยบายเวลา (app config กลางทั้งระบบ)

decisions.md รอบที่ 2: hold, reminder, เส้นตายยกเลิกฟรี, จองล่วงหน้าขั้นต่ำ/สูงสุด เป็นค่ากลางทั้งระบบ ไม่มีหน้าตั้งค่าต่อร้านใน MVP (ต่อร้าน = Later) ผมรวม `slotStepMinutes` ไว้ในกลุ่มเดียวกันด้วยเพราะเป็นค่าเวลาที่ไม่มีหน้าตั้งค่าเหมือนกัน

| ค่า | env (optional) | default | ช่วงที่ยอมรับ |
|---|---|---|---|
| `holdMinutes` | `BOOKING_HOLD_MINUTES` | 10 | 1-60 |
| `reminderHoursBefore` | `BOOKING_REMINDER_HOURS_BEFORE` | 24 | 1-168 |
| `cancelDeadlineHours` | `BOOKING_CANCEL_DEADLINE_HOURS` | 24 | 0-168 |
| `minNoticeMinutes` | `BOOKING_MIN_NOTICE_MINUTES` | 120 | 0-10080 |
| `maxAdvanceDays` | `BOOKING_MAX_ADVANCE_DAYS` | 60 | 1-365 |
| `slotStepMinutes` | `BOOKING_SLOT_STEP_MINUTES` | 30 | 5,10,15,20,30,60 |

การออกแบบ (ให้ย้ายเป็นต่อร้านได้โดยไม่แตะ domain):
- **จุดเดียว**: `server/config/booking-policy.ts` export `type BookingPolicy` และ `getBookingPolicy(tenantId): Promise<BookingPolicy>` ค่ามาจาก env ที่ parse ด้วย Zod ใน `lib/env.ts` (ค่าผิดช่วง = แอปไม่ start) MVP ไม่สนใจ `tenantId` แต่ **รับไว้ในลายเซ็นตั้งแต่แรก** และเป็น async เพื่อให้วันหนึ่งอ่านจาก DB ได้โดยไม่ต้องแก้ผู้เรียก
- **Domain ไม่อ่าน config เอง**: slot engine, `isSlotBookable`, กฎยกเลิก, การคำนวณ `hold_expires_at`/เวลา reminder รับ `policy: BookingPolicy` เป็นพารามิเตอร์ service เป็นผู้เรียก `getBookingPolicy` ครั้งเดียวต่อ operation (test ส่ง policy ปลอมได้ตรงๆ)
- **ค่าที่ต้องคงที่ต่อการจอง ถูกบันทึกเป็น instant ตอนจอง** (`hold_expires_at`, `notifications.next_attempt_at`) เปลี่ยน config ภายหลังไม่กระทบ hold/reminder ที่สร้างแล้ว ส่วน `cancelDeadlineHours` ประเมินตอนยกเลิกด้วยค่าปัจจุบัน (ยอมรับใน MVP เพราะค่าเปลี่ยนได้เฉพาะตอน deploy; ถ้าทำต่อร้านค่อยพิจารณา snapshot เส้นตายลงนัด)
- **ทางย้ายเป็นต่อร้าน (Later)**: เพิ่มตาราง `tenant_booking_policies` (RLS, คอลัมน์ nullable = override) แล้วให้ `getBookingPolicy` merge override ทับค่ากลาง + หน้า settings ของ Owner ไม่ต้องแก้ slot engine/service (ดู schema.md หัวข้อ 7)
- UI แสดงค่าเหล่านี้จาก policy เสมอ (เช่น "ยกเลิกฟรีก่อน {n} ชม.") ไม่ hardcode ตัวเลขใน `i18n/th.ts`

## 11. การสังเกตการณ์และคุณภาพ

- Structured logging (pino) พร้อม `requestId`, `tenantId` (ห้าม log PII ของลูกค้า)
- Test pyramid: unit (slot engine, state machine, policy, time) → integration กับ Postgres จริง (constraint, RLS, concurrency, worker) → e2e Playwright เฉพาะ happy path จองและ dashboard
- CI (GitHub Actions): lint, typecheck, test โดยมี Postgres เป็น service container
- Security header พื้นฐาน, CSRF ของ Server Actions ใช้กลไกของ Next, validation ด้วย Zod ทุกขอบเขต

## 12. ประเด็นรอตัดสินใจ

ข้อขัดแย้งที่พบในเอกสารเดิม (ตัดสินใจเบื้องต้นแล้วเพื่อเดินต่อ แต่ขอให้ PO/เจ้าของยืนยัน):

ข้อ 5, 6, 9, 10, 14 ได้คำตอบแล้วใน decisions.md รอบที่ 2, ข้อ 16 (นโยบายคืนมัดจำเมื่อลูกค้ายกเลิก) ได้คำตอบในรอบที่ 3, ข้อ 15 (มัดจำเข้าหลังนัดถูกยกเลิกหรือหลังเวลาเริ่ม → `refund_required` ไม่ชุบนัด) และข้อ 17 (ร้านยกเลิก → คืนเต็มเสมอ `refund_reason='shop_cancelled'`) ได้คำตอบในรอบที่ 4 ตรงกับสมมติฐานเดิม จึงนำออก (ผลอยู่ใน ADR-0005, ADR-0007, หัวข้อ 7, 8, 10 และ 10.1) ข้อ 13 (ข้อมูลลูกค้า) ได้คำตอบในรอบที่ 4 และ 5: จองออนไลน์บังคับอีเมล เบอร์ไม่บังคับ; นัดที่ร้านสร้างบังคับชื่อและเบอร์ อีเมลไม่บังคับ (ผลอยู่ใน schema.md ตาราง appointments) ส่วนการไม่มีตาราง customer แยกเป็นการออกแบบ (schema.md หัวข้อขยายในอนาคต) จึงนำออก คงเลขข้อเดิมไว้เพราะ tasks.md อ้างอิงเลขข้อ

| # | ประเด็น | ข้อเสนอ/สมมติฐานที่ใช้ | ผลกระทบถ้าเปลี่ยน |
|---|---|---|---|
| 1 | US-15 เขียนถึง "นัดถูกเลื่อน" แต่ reschedule อยู่ใน Later | ตัดออก: มีเฉพาะยกเลิก (ยกเลิก+จองใหม่) | ต่ำ |
| 2 | US-08 (M2) ต้องเตือนนัดที่ชนวันหยุด แต่ตาราง appointment เพิ่งมีใน M3 | M2 ทำ CRUD วันหยุดก่อน, ส่วนเตือนนัดชนทำใน T3.7 | ต่ำ |
| 3 | US-03 (M1) เชิญด้วยอีเมล แต่ระบบอีเมลมาใน M4 | M1 แสดงลิงก์เชิญให้ Owner คัดลอก, M4 เพิ่มการส่งเมลผ่าน outbox (T4.10) | ต่ำ |
| 4 | US-16 (M5) ต้องมี state hold แต่ constraint อยู่ M3 | ใส่ status `pending_payment`/`hold_expires_at` และ constraint ครอบสถานะนี้ตั้งแต่ M3 กัน migrate constraint ทีหลัง | ต่ำ |
| 7 | ผู้ให้บริการชำระ | ใช้ `fake` provider (ไม่ต้องมี key, clone แล้วรันได้) เป็นหลัก; Stripe test mode เป็น adapter เสริมใน T5.9 | ต่ำ |
| 8 | ผู้ให้บริการอีเมลตอน deploy | local ใช้ Mailpit; deploy บน Vercel ใช้ SMTP sandbox (เช่น Mailtrap) หรือ Resend ผ่าน adapter เดียว ต้องมีบัญชี | ต่ำ |
| 11 | "ใครก็ได้" เลือกพนักงานอย่างไร | สมมติฐาน: เลือกคนที่ว่างและมีนัดน้อยที่สุดในวันนั้น เสมอกันเรียงตาม `sort_order` (Q7: ลูกค้าเลือกคนหรือ "ใครก็ได้" ได้) | ต่ำ |
| 12 | ความยาวกะข้ามเที่ยงคืน | ไม่รองรับแถวเดียว (ร้านผับ/บาร์ไม่ใช่กลุ่มเป้าหมาย) | ต่ำ |
