# Task Breakdown (M1-M5)

อ้างอิง milestone จาก `mvp-scope.md` และ story จาก `backlog.md` การออกแบบอยู่ใน `architecture.md`, `schema.md`, `adr/`

## วิธีใช้
- 1 task = dev ทำจบในรอบเดียว (ราว 0.5-1 วันทำงาน) ถ้าใหญ่กว่านั้นให้แตกเพิ่มก่อนเริ่ม
- ทำตามลำดับเลข เว้นแต่ระบุ "ขนานได้"; `Dep` = ต้องเสร็จก่อน
- ทุก task: เพิ่ม/อัปเดต test ที่เกี่ยวข้อง, `lint + typecheck + test` ผ่าน, ไม่ทำลาย migration เดิม (เพิ่ม migration ใหม่เสมอ)
- ทุก milestone ต้อง demo ได้ end-to-end ตาม "เกณฑ์ว่าเสร็จ" ของ milestone นั้น
- path ด้านล่างอิงโครงสร้างใน `architecture.md` หัวข้อ 4 (`src/` เป็นราก)
- ข้อความ UI ภาษาไทยอยู่ใน `i18n/th.ts`; README/เอกสารสมัครงาน (รวม `docs/booking-concurrency.md`) เป็นภาษาอังกฤษ

---

## M1: Foundation - Tenant, Auth, RBAC (US-01 ถึง US-04)

### T1.1 Bootstrap โปรเจกต์
- ไฟล์: `package.json`, `tsconfig.json` (strict), `eslint`, `prettier`, `vitest.config.ts`, `src/lib/env.ts` (Zod parse env), `docker-compose.yml` (postgres:16, mailpit), `.env.example`, `.gitignore`
- ทำ: สร้าง Next.js App Router + TypeScript, pnpm, ตั้ง ESLint `no-restricted-imports` ตามกฎ dependency ใน architecture.md หัวข้อ 3
- เสร็จเมื่อ: `pnpm dev` เปิดหน้าแรกได้, `docker compose up -d` ขึ้น Postgres+Mailpit, `pnpm lint && pnpm typecheck && pnpm test` ผ่าน (มี test ตัวอย่าง 1 ข้อ), env ผิดแล้ว app ไม่ start พร้อมข้อความชัด

### T1.2 CI
- Dep: T1.1
- ไฟล์: `.github/workflows/ci.yml`
- เสร็จเมื่อ: push แล้วรัน lint, typecheck, test โดยมี Postgres 16 เป็น service container; fail เมื่อ test แดง; cache pnpm

### T1.3 DB foundation: roles, extensions, clients
- Dep: T1.1
- ไฟล์: `drizzle.config.ts`, `drizzle/0000_extensions_roles.sql` (custom), `src/server/db/client.ts` (role `app_rw`), `src/server/db/system.ts` (role เจ้าของ), `src/server/db/errors.ts`, `scripts/migrate.ts`, `scripts/db-reset.ts`
- ทำ: extension `btree_gist`, `citext`; สร้าง role `app_rw` (NOBYPASSRLS); `pnpm db:migrate`, `pnpm db:reset`
- เสร็จเมื่อ: migrate บน DB ว่างสำเร็จซ้ำได้ (idempotent), test integration เชื่อมต่อได้ทั้ง 2 client และยืนยันว่า `app_rw` ไม่ใช่ superuser/ไม่ bypass RLS

### T1.4 Schema M1 + RLS + withTenant
- Dep: T1.3
- ไฟล์: `src/server/db/schema/{tenants,users,memberships,invitations,staff,rate-limits}.ts`, `drizzle/0001_m1_rls.sql` (RLS, policy, grant ตาม schema.md หัวข้อ 5), `src/server/db/tenant.ts` (`withTenant`), `src/server/modules/_shared/context.ts` (`TenantContext`)
- ทำ: ตารางตาม schema.md (tenants, users, memberships, invitations, staff, rate_limits) พร้อม composite FK, `unique(tenant_id,id)`; `staff` ใส่ไว้ตั้งแต่ตอนนี้เพราะ RBAC ใช้ `staffId` (`user_id` nullable + composite FK ไป memberships `ON DELETE SET NULL (user_id)`); `tenants` ไม่มีคอลัมน์นโยบายเวลา
- เสร็จเมื่อ: tests/integration: (ก) guard test ทุกตารางที่มี `tenant_id` เปิด RLS และมี policy (ข) seed 2 tenant, ตั้ง context A แล้ว select/update/delete ข้อมูล B ไม่ได้ (ค) ไม่ตั้ง context เห็น 0 แถว (ง) `app_rw` อ่าน `users.password_hash` ไม่ได้ (จ) insert แถวที่ `tenant_id` ไม่ตรง context ถูกปฏิเสธ

### T1.5 Shared lib: errors, links, ids, logger, clock
- Dep: T1.1 (ขนานกับ T1.3 ได้)
- ไฟล์: `src/lib/errors.ts` (`AppError` + code), `src/lib/links.ts` (HMAC sign/verify ตาม ADR-0006), `src/lib/ids.ts` (reference code Crockford base32), `src/server/adapters/clock.ts`, `src/lib/logger.ts` (pino)
- เสร็จเมื่อ: unit test: signature ถูก/ผิด/kind ผิด/version ผิด, constant-time compare ถูกเรียก, reference code ไม่มีตัวอักษรกำกวม และ format ถูก

### T1.6 สมัครร้าน (US-01)
- Dep: T1.4, T1.5
- ไฟล์: `src/server/modules/tenants/{service,schema}.ts`, `src/server/modules/tenants/reserved-slugs.ts`, `src/app/(auth)/signup/page.tsx`, `src/i18n/th.ts`
- ทำ: Zod validate (อีเมล, รหัสผ่านอย่างน้อย 10 ตัว, ชื่อร้าน, slug, timezone จากรายการ IANA; ไม่มีค่านโยบายเวลาต่อร้าน เพราะเป็น app config กลาง ดู T2.6); transaction เดียวสร้าง tenant + user + membership(owner) ผ่าน system client; hash argon2id
- เสร็จเมื่อ: AC ของ US-01 ครบ; slug ซ้ำ (ไม่สนตัวพิมพ์) ได้ error ไม่มีแถวเหลือค้าง (rollback); slug สงวนถูกปฏิเสธ; สมัครพร้อมกัน 2 คำขอ slug เดียวกันได้สำเร็จ 1 (test)

### T1.7 Login/Logout + rate limit (US-02)
- Dep: T1.6
- ไฟล์: `src/server/auth/{config,password,session}.ts`, `src/app/api/auth/[...nextauth]/route.ts`, `src/app/(auth)/login/page.tsx`, `src/server/modules/auth/rate-limit.ts`
- ทำ: Auth.js Credentials + JWT (ADR-0006); `rate-limit.ts` fixed window ใน Postgres; ข้อความ login ผิดเหมือนกันทุกกรณี
- เสร็จเมื่อ: AC ของ US-02; ผิดเกินกำหนด (เช่น 5 ครั้ง/15 นาที ต่อ IP+อีเมล) ได้ 429 แม้ใส่รหัสถูก; หลัง logout เข้า `/app/...` ถูก redirect ไป login; test ของ rate limiter ด้วย Clock ปลอม

### T1.8 Tenant context + RBAC wrapper
- Dep: T1.4, T1.7
- ไฟล์: `src/server/auth/policy.ts` (ตาราง permission ตาม architecture.md หัวข้อ 6), `src/server/auth/tenant-context.ts` (`requireTenantContext(slug)`), `src/server/auth/tenant-action.ts` (`tenantAction`, registry), `src/server/modules/memberships/queries.ts`
- ทำ: resolve slug → tenant → membership จาก DB; resolve `ctx.staffId` จาก `staff.user_id = userId` ในร้านนั้น (ไม่มี = `null`); ไม่เป็นสมาชิก = 404; permission ไม่พอ = 403; ลงทะเบียน action ใน registry
- เสร็จเมื่อ: unit test ของ `can()` ครอบคลุมตาราง role x action (รวม resource เป็นนัดของตัวเอง/ของคนอื่น และ Staff ที่ `staffId = null` ได้ false ทุก action ของนัด); integration: user ร้าน A เข้า `/app/{slugB}` ได้ 404; role ที่ถูกถอนมีผลใน request ถัดไป

### T1.9 Dashboard shell
- Dep: T1.8
- ไฟล์: `src/app/app/[tenantSlug]/layout.tsx`, `src/app/app/[tenantSlug]/page.tsx`, `src/app/app/page.tsx` (เลือกร้านถ้ามีหลายร้าน), components nav/logout
- เสร็จเมื่อ: login แล้วเข้า dashboard ร้านตัวเอง; เมนูแสดงตาม role (Staff ไม่เห็นเมนู settings/reports); responsive บนมือถือ

### T1.10 เชิญสมาชิก (US-03)
- Dep: T1.8
- ไฟล์: `src/server/modules/memberships/{service,schema}.ts`, `src/app/app/[tenantSlug]/members/page.tsx`, `src/app/(auth)/invite/[token]/page.tsx`
- ทำ: Owner สร้างคำเชิญ (อีเมล+role) ได้ลิงก์ signed ให้คัดลอก (ส่งอีเมลอัตโนมัติทำใน T4.10); หน้ารับคำเชิญ: ผู้ใช้ใหม่ตั้งรหัสผ่าน หรือผู้ใช้เดิม login แล้วกดรับ; accept แบบ conditional UPDATE
- เสร็จเมื่อ: AC ของ US-03; ลิงก์หมดอายุ/ใช้แล้ว/เพิกถอน ใช้ไม่ได้; ใช้ลิงก์พร้อมกัน 2 ครั้งสำเร็จ 1; Staff เรียก action เชิญได้ 403

### T1.11 จัดการสมาชิก
- Dep: T1.10
- ไฟล์: `src/server/modules/memberships/service.ts` (เพิ่ม), `members/page.tsx`
- ทำ: เปลี่ยน role, ลบสมาชิก, เพิกถอนคำเชิญ; ห้ามลบ/ลด Owner คนสุดท้าย (lock แถว tenant ใน tx)
- เสร็จเมื่อ: test: 2 คำขอลดระดับ Owner สองคนพร้อมกันเหลือ Owner อย่างน้อย 1; Staff ทำไม่ได้

### T1.12 Tenant isolation และ RBAC matrix test (US-04)
- Dep: T1.8-T1.11
- ไฟล์: `tests/integration/isolation/*.test.ts`, `tests/helpers/{two-tenants,as-user}.ts`
- ทำ: test วน registry ของ `tenantAction`/route ทุกตัว: ไม่ login → 401, ร้านอื่น → 404, role ไม่พอ → 403; registry มี flag `appointmentScoped` สำหรับ endpoint ที่รับ appointment id เพื่อให้ T4.6-T4.8 เพิ่มกรณี "Staff เรียกนัดของ Staff อื่นในร้านเดียวกัน → 404" (ทั้ง endpoint อ่านและเขียน) เข้า matrix อัตโนมัติ, flag `appointmentListScoped` สำหรับ endpoint ที่คืนรายการนัด (รายการ/ปฏิทิน/ตัวกรอง) เพื่อเพิ่มกรณี "Staff A ได้ผลที่ไม่มีนัดของ Staff B หรือของช่างไม่มีบัญชีเลย" (Staff เห็นเฉพาะนัดของตัวเองทั้งอ่านและเขียน, decisions.md รอบที่ 4) และ flag `staffScopedInput` สำหรับ endpoint ที่รับ `staffId` ใน input (T4.8 สร้างนัด walk-in/โทร) เพื่อเพิ่มกรณี "Staff ส่ง `staffId` ของช่างคนอื่น → 403 และจำนวนแถวในตารางเป้าหมายไม่เพิ่ม" อัตโนมัติ (ใน M1 ยังไม่มี endpoint ของนัด ให้เตรียม helper ทั้งสามแบบไว้); ผูกเข้า CI ให้ endpoint ใหม่ที่ไม่อยู่ใน registry ทำให้ test แดง
- เสร็จเมื่อ: AC ของ US-04 ผ่านใน CI

### T1.13 Seed ข้อมูลตัวอย่างและปิด M1
- Dep: T1.12
- ไฟล์: `scripts/seed.ts` (idempotent), `src/server/db/seed/{tenants,users}.ts`
- ทำ: 2 ร้านตัวอย่าง (ร้านเสริมสวย `Asia/Bangkok` และร้านตัดผม `Pacific/Auckland` เพื่อโชว์ต่างโซน/DST), แต่ละร้านมี 1 Owner + 1 Staff (มีบัญชี); รหัสผ่าน demo ใน README (ช่างที่ไม่มีบัญชีเพิ่มใน T2.11)
- เสร็จเมื่อ: `pnpm db:reset && pnpm seed` ใช้ login ทั้ง 4 บัญชีได้; **M1 DoD**: AC ทุกข้อของ US-01-04 ผ่าน, test ข้าม tenant+role ครอบคลุมทุก endpoint, CI เขียว

---

## M2: ตั้งค่าร้านและ Availability (US-05 ถึง US-10)

### T2.1 Schema: catalog + schedule
- Dep: M1
- ไฟล์: `src/server/db/schema/{services,staff-services,working-hours,staff-breaks,time-off}.ts`, `drizzle/0002_catalog_schedule.sql` (custom: exclusion ของกะ/พัก, RLS ให้ตารางใหม่ผ่าน helper)
- เสร็จเมื่อ: guard test ผ่านกับตารางใหม่; test: กะซ้อนทับวันเดียวกันถูกปฏิเสธโดย DB, `end <= start` ถูกปฏิเสธ, `deposit > price` ถูกปฏิเสธ, composite FK กัน staff ข้ามร้าน

### T2.2 จัดการบริการ (US-05)
- Dep: T2.1
- ไฟล์: `src/server/modules/catalog/{service,schema,queries}.ts`, `src/app/app/[tenantSlug]/services/*`
- เสร็จเมื่อ: AC ของ US-05; ปิดบริการไม่ลบแถว; ข้อความ validation ไทยชัดเจน; Owner เท่านั้นที่แก้ได้ (เพิ่มเข้า matrix test)

### T2.3 จัดการพนักงานและบริการที่ทำได้ (US-06)
- Dep: T2.2
- ไฟล์: `src/server/modules/catalog/staff-service.ts`, `src/app/app/[tenantSlug]/staff/*`
- ทำ: Owner เพิ่มช่างได้ทันทีด้วยชื่อที่แสดงเท่านั้น (`user_id = NULL`, ไม่ต้องเชิญ ไม่ต้องมีอีเมล; decisions.md รอบที่ 2), แก้/ปิด staff, ผูก/ยกเลิกผูกกับ membership ของร้านภายหลังได้ (dropdown แสดงเฉพาะสมาชิกที่ยังไม่ถูกผูก), เลือกบริการที่ทำได้
- เสร็จเมื่อ: AC ของ US-06; สร้างช่างไม่มีบัญชีแล้วจองได้ตามปกติ (ทดสอบซ้ำใน T3.3); ผูก user ที่ไม่ใช่สมาชิกร้านถูกปฏิเสธโดย FK; ผูก user เดียวกับ 2 staff ในร้านเดียวถูกปฏิเสธ; ลบ membership แล้ว `staff.user_id` เป็น NULL และ staff/นัดเดิมยังอยู่ (test FK `ON DELETE SET NULL (user_id)`); staff ที่ปิดแล้วไม่ถูกเสนอใน query ฝั่งสาธารณะ

### T2.4 เวลาทำการและช่วงพัก (US-07)
- Dep: T2.3
- ไฟล์: `src/server/modules/schedule/{service,schema,validation}.ts`, `src/app/app/[tenantSlug]/staff/[staffId]/schedule/*`
- ทำ: UI ตั้งรายสัปดาห์ (หลายกะต่อวัน), ช่วงพัก, ปุ่ม "คัดลอกไปพนักงานคนอื่น"; validation: พักต้องอยู่ในกะ, เริ่ม < จบ, ไม่ซ้อน
- เสร็จเมื่อ: AC ของ US-07; unit test ของ `validation.ts` ครอบคลุมพักนอกกะ/ซ้อน/ขอบ 24:00

### T2.5 วันหยุดร้านและรายพนักงาน (US-08, ยกเว้นเตือนนัดชน)
- Dep: T2.3
- ไฟล์: `src/server/modules/schedule/time-off.ts`, `src/app/app/[tenantSlug]/time-off/*`
- เสร็จเมื่อ: เพิ่ม/ลบช่วงหยุด (ทั้งร้าน/รายคน) ได้; ช่วงวันที่ไม่ถูกต้องถูกปฏิเสธ; ส่วนเตือนนัดชนทำใน T3.7

### T2.6 ตั้งค่าร้าน: timezone (US-09) + app config นโยบายเวลากลาง
- Dep: M1
- ไฟล์: `src/server/modules/tenants/settings.ts`, `src/app/app/[tenantSlug]/settings/*`, `src/server/config/booking-policy.ts` (+ test), `src/lib/env.ts` (เพิ่ม `BOOKING_*`), `.env.example`
- ทำ: (ก) หน้า settings ของ Owner แก้ชื่อร้านและ timezone (รายการ IANA ค้นหาได้) เท่านั้น **ไม่มีฟอร์มนโยบายเวลา** (decisions.md รอบที่ 2: ค่ากลางทั้งระบบ, ต่อร้าน = Later); เปลี่ยน timezone ไม่ได้เมื่อมีนัดอนาคต (ADR-0004; บังคับเต็มรูปแบบหลัง T3.1 — ตอนนี้ใส่ interface ตรวจไว้ก่อน) (ข) `BookingPolicy` + `getBookingPolicy(tenantId)` (async, รับ `tenantId` แม้ MVP ไม่ใช้) อ่านจาก env ที่ Zod parse พร้อม default และช่วงตาม architecture.md หัวข้อ 10.1
- เสร็จเมื่อ: timezone ผิดถูกปฏิเสธ; เฉพาะ Owner; แสดงเวลาปัจจุบันของร้านใต้ช่องเลือกโซนเพื่อให้ตรวจเห็น; ไม่ตั้ง env ได้ค่า default; env นอกช่วงทำให้แอปไม่ start พร้อมข้อความชัด; ESLint กันไม่ให้ `server/modules/**/slots.ts` และ domain pure อื่น import ค่า runtime จาก `server/config` (ใช้ได้เฉพาะ `import type`; ต้องรับ policy เป็นพารามิเตอร์)

### T2.7 `lib/time.ts` และชุด test
- Dep: T1.1 (ขนานกับ T2.1-T2.6 ได้)
- ไฟล์: `src/lib/time.ts`, `src/lib/time.test.ts`
- ทำ: `wallToUtc`, `localDayRangeUtc`, `weekdayOf(date, zone)`, `formatInZone`, `isValidZone`, ตามกฎ DST ใน ADR-0004; `formatInZone` ใช้ locale คงที่ `th-TH-u-ca-buddhist` (ปี พ.ศ., decisions.md รอบที่ 2) เป็นจุดเดียวของการจัดรูปแบบวันที่ทั้งระบบ
- เสร็จเมื่อ: test table-driven: Bangkok, Auckland (เปลี่ยน DST), New_York (วัน 23 และ 25 ชม.), Kolkata (offset ครึ่งชม.), เวลาท้องถิ่นที่ไม่มีอยู่/กำกวม, วันที่ท้องถิ่นต่างจากวัน UTC; ปีแสดงเป็น พ.ศ. (2026-12-31T17:30Z ที่ Bangkok = 1 ม.ค. 2570) ส่วนค่าที่คืนให้ API/URL เป็น ISO ค.ศ.; ESLint ห้ามเรียก `toLocaleDateString`/`Intl.DateTimeFormat` นอก `lib/time.ts`

### T2.8 Slot engine (pure function)
- Dep: T2.7
- ไฟล์: `src/server/modules/availability/{slots.ts,slots.test.ts,types.ts}`
- ทำ: `computeSlots({ date, tenant, policy, service, staffList, hours, breaks, timeOff, occupied, now, filters })` → slot (UTC) ต่อ staff (`tenant` ให้แค่ timezone, ค่าเวลามาจาก `policy: BookingPolicy`; ถ้า T2.6 ยังไม่เสร็จ ให้สร้างแค่ `type BookingPolicy` ใน `src/server/config/booking-policy.ts` ก่อน เพื่อให้ขนานกันได้); ตัดพัก/วันหยุด/นัดที่ occupy (รวม hold ที่ยังไม่หมดอายุ), ใส่ `minNoticeMinutes`/`maxAdvanceDays`, ตาม `slotStepMinutes` นับจาก 00:00 ท้องถิ่น, slot ต้องจบภายในกะ; มี `isSlotBookable(slot)` ใช้ซ้ำตอนจอง
- เสร็จเมื่อ: unit test ครอบคลุม: คาบเกี่ยวช่วงพัก, บริการยาวกว่าช่องว่าง, กะจบ 24:00 และ slot ที่ข้ามเที่ยงคืน UTC, วัน DST (23/25 ชม.), ต่างโซนกับลูกค้า, วันหยุดทั้งร้าน/รายคน, นัดซ้อนบางส่วน, hold หมดอายุ, ติดขอบ min notice/max advance, ไม่มีกะ = ไม่มี slot; coverage ของไฟล์นี้สูง (เป้าหมาย > 95% branch)

### T2.9 Availability service + public API
- Dep: T2.2-T2.5, T2.8
- ไฟล์: `src/server/modules/availability/{service,queries,schema}.ts`, `src/app/api/public/[slug]/availability/route.ts`, `src/server/modules/tenants/lookup.ts` (resolve slug ด้วย system client)
- ทำ: โหลดข้อมูล (ภายใน `withTenant`) → เรียก engine; รองรับ `staffId` หรือ `any` (รวม slot); คืนวันถัดไปที่มี slot เมื่อวันนั้นเต็ม (limit 14 วัน); rate limit; Zod validate query
- เสร็จเมื่อ: integration: slug ไม่มี = 404, ได้เฉพาะข้อมูลร้านนั้น (test ข้ามร้าน), staff ที่ปิด/ไม่ทำบริการนั้นไม่ปรากฏ, response มี `tenantTimezone`

### T2.10 หน้าจองสาธารณะ (ดูอย่างเดียว) `/{slug}`
- Dep: T2.9
- ไฟล์: `src/app/[slug]/page.tsx`, `src/app/[slug]/_components/{ServicePicker,StaffPicker,DatePicker,SlotGrid}.tsx`
- ทำ: เลือกบริการ → พนักงาน/ใครก็ได้ → วัน → slot; แสดงโซนเวลาของร้านชัดเจน + เวลาท้องถิ่นของลูกค้าเมื่อต่างกัน; mobile-first; empty state + แนะนำวันถัดไป; ยังกดจองไม่ได้
- เสร็จเมื่อ: AC ของ US-10; Playwright/จริงบนมือถือเห็นเวลาตรงกับร้าน seed ทั้ง 2 โซน; metadata `noindex` ไม่จำเป็น

### T2.11 Seed M2 และปิด M2
- Dep: T2.10
- ไฟล์: `scripts/seed.ts` (เพิ่ม), `src/server/db/seed/{catalog,schedule}.ts`
- ทำ: บริการ (ตัดผม, ทำสี, สปาผม ฯลฯ), พนักงานร้านละ 3 คน (1 คนผูกบัญชี Staff จาก T1.13, อย่างน้อย 1 คนเป็นช่างไม่มีบัญชี) เวลาทำการต่างกัน มีพักเที่ยง และวันหยุดตัวอย่าง
- เสร็จเมื่อ: **M2 DoD**: slot ถูกต้องตามเวลาทำการ/พัก/วันหยุด/timezone; unit test engine ผ่านกรณีขอบทั้งหมดใน mvp-scope; `/{slug}` แสดงเฉพาะร้านนั้น

---

## M3: Booking Core + Concurrency (US-11, US-12)

### T3.1 Schema appointments + exclusion constraint
- Dep: M2
- ไฟล์: `src/server/db/schema/{appointments,appointment-status-events}.ts`, `drizzle/0003_appointments.sql` (custom: `appointments_no_overlap`, check, partial index, RLS, grant append-only สำหรับ events)
- ทำ: ตามคอลัมน์ใน schema.md รวม `hold_expires_at`, `pending_payment`, snapshot, `idempotency_key`, `link_version` (ใส่ให้ครบตั้งแต่ตอนนี้ ตาม architecture.md ประเด็นรอตัดสินใจข้อ 4); `customer_email` nullable + check ตาม `source` (online ต้องมีอีเมล, manual ต้องมีเบอร์, manual ห้าม `pending_payment`; decisions.md รอบที่ 4)
- เสร็จเมื่อ: test SQL ตรง: ซ้อนบางส่วนถูกปฏิเสธ (23P01), ติดกัน (11:00/11:00) ผ่าน, ต่างพนักงานผ่าน, สถานะ cancelled/expired ไม่กัน, `pending_payment` กัน, composite FK กัน staff/service ข้ามร้าน, status_events แก้/ลบไม่ได้, online ไม่มีอีเมล/manual ไม่มีเบอร์/manual เป็น `pending_payment` ถูก DB ปฏิเสธ; guard test RLS ผ่าน

### T3.2 State machine ของนัด
- Dep: T3.1 (ขนานกับ T3.3 ได้)
- ไฟล์: `src/server/modules/appointments/appointment-state.ts` + test
- เสร็จเมื่อ: pure function `canTransition(from,to)` ตามแผนผังใน schema.md; test ตารางทุกคู่สถานะ (cancelled → completed ถูกปฏิเสธ)

### T3.3 `bookAppointment` service
- Dep: T3.1, T2.8
- ไฟล์: `src/server/modules/appointments/{book.ts,errors.ts,schema.ts}`, `src/server/db/errors.ts` (แมป 23P01 → `SLOT_TAKEN`)
- ทำ: ตามลำดับใน architecture.md หัวข้อ 8: validate, `withTenant`, โหลดข้อมูลใน tx + `getBookingPolicy(tenantId)`, ตรวจด้วย `isSlotBookable(slot, policy)`, lazy sweep hold หมดอายุ, INSERT, status_event; `any` → ลองพนักงานทีละคนด้วย SAVEPOINT ตามกลยุทธ์ใน architecture.md (ข้อ 11 ของประเด็นรอตัดสินใจ); `idempotencyKey` ซ้ำ → คืนผลเดิม; ตอนนี้นัดเป็น `confirmed` ทันที (มัดจำมาใน M5); คืน reference_code + manage link (ตรงกับ ADR-0006)
- เสร็จเมื่อ: integration: จองสำเร็จได้แถวถูกต้อง+snapshot+status_event; slot อดีต/ใกล้เกิน min notice/เกิน max advance/นอกเวลาทำการ/staff ไม่ทำบริการ ถูกปฏิเสธ; service/staff ร้านอื่นถูกปฏิเสธ; `any` เลือกคนที่ว่าง; จองกับช่างที่ไม่มีบัญชี (`user_id = NULL`) สำเร็จเหมือนช่างที่มีบัญชี

### T3.4 Public POST API + rate limit
- Dep: T3.3
- ไฟล์: `src/app/api/public/[slug]/appointments/route.ts`
- ทำ: Zod validate (ชื่อ, อีเมล, เบอร์ optional รูปแบบสากล, ความยาวสูงสุด), rate limit ต่อ IP+slug, map `AppError` → HTTP (201/409/422/429)
- เสร็จเมื่อ: test ผ่านทุก status code; ข้อมูลผิดรูปแบบไม่สร้างนัด; response ไม่มีข้อมูลนัดของคนอื่น

### T3.5 UI ฟอร์มจองและหน้ายืนยัน
- Dep: T3.4, T2.10
- ไฟล์: `src/app/[slug]/_components/BookingForm.tsx`, `src/app/[slug]/confirmed/[ref]/page.tsx`
- ทำ: ต่อจาก SlotGrid → ฟอร์ม (ชื่อ อีเมล เบอร์; ไม่มีหมายเหตุใน MVP ตามที่ PO ตัดสินเมื่อ 2026-12-08 เพราะ schema ไม่มีคอลัมน์และ screens.md P4 ไม่มีช่องนี้) → หน้ายืนยันแสดง reference code + เวลาตามโซนร้าน; ส่ง `idempotencyKey` (สร้างฝั่ง client ต่อการเปิดฟอร์ม); เมื่อ `SLOT_TAKEN` แสดง "ช่วงเวลานี้ถูกจองแล้ว" และรีโหลด slot พร้อมเสนอเวลาใกล้เคียง; ปุ่มกดซ้ำถูก disable
- เสร็จเมื่อ: AC ของ US-11; กดส่งซ้ำ 2 ครั้งไม่ได้นัดซ้ำ; นัดปรากฏในฐานข้อมูล (dashboard มาใน M4)

### T3.6 Concurrency test harness
- Dep: T3.3
- ไฟล์: `tests/integration/concurrency/booking.test.ts`, `tests/helpers/parallel.ts`
- ทำ: ใช้ connection pool จริง (ไม่ mock) ยิง N=20-50 คำขอพร้อมกันผ่าน `bookAppointment`: (ก) slot เดียว พนักงานเดียว → สำเร็จ 1 (ข) ช่วงซ้อนบางส่วนหลายแบบ → สำเร็จ 1 (ค) `any` ต่อ N คนในร้าน M คน → สำเร็จ M (ง) ยกเลิกแล้วจองใหม่พร้อมกัน → สำเร็จ 1; วนซ้ำ 50 รอบต่อ test โดยสุ่มลำดับ
- เสร็จเมื่อ: รันใน CI เขียวสม่ำเสมอ (รัน 20 ครั้งติดกันในเครื่อง ไม่ flaky); ตรวจผลจากฐานข้อมูลจริง (นับแถว occupy ต่อ staff) ไม่ใช่แค่ผลที่ฟังก์ชันคืน

### T3.7 เตือนนัดที่ชนวันหยุด (ปิด US-08)
- Dep: T3.1, T2.5
- ไฟล์: `src/server/modules/schedule/conflicts.ts`, ปรับ `time-off/*` UI
- เสร็จเมื่อ: เพิ่มวันหยุดที่ทับกับนัดที่ occupy แล้วแสดงรายการนัดที่ชน (ไม่ลบ/ไม่ยกเลิกอัตโนมัติ); คำนวณช่วงวันตาม timezone ร้าน (test ที่ขอบวัน); เปิดบังคับกฎ "เปลี่ยน timezone ไม่ได้เมื่อมีนัดอนาคต" ของ T2.6

### T3.8 เอกสารเรื่องกันจองซ้ำ (อังกฤษ)
- Dep: T3.6
- ไฟล์: `docs/booking-concurrency.md`
- เนื้อหา: ปัญหา race condition พร้อมตัวอย่าง timeline, ทางเลือกที่พิจารณา (สรุปจาก ADR-0002), วิธีที่เลือกและทำไมทำงานถูก, edge case (hold หมดอายุ, ติดกัน, any-staff), วิธีทดสอบ (ลิงก์ไฟล์ test), trade-off และข้อจำกัด
- เสร็จเมื่อ: อ่านจบใน ~5 นาที ผู้ไม่รู้จักโปรเจกต์เข้าใจ; **M3 DoD**: concurrency test ผ่านสม่ำเสมอ, ซ้อนบางส่วนถูกปฏิเสธ, มีเอกสารนี้

---

## M4: จัดการนัด + แจ้งเตือน (US-13, US-14, US-15)

### T4.1 Schema notifications + enqueue helper
- Dep: M3
- ไฟล์: `src/server/db/schema/notifications.ts`, `drizzle/0004_notifications.sql` (RLS, partial index), `src/server/modules/notifications/enqueue.ts`
- ทำ: `enqueue(tx, {...})` ใช้ `ON CONFLICT (tenant_id, dedupe_key) DO NOTHING`; `cancelPendingForAppointment(tx, appointmentId)`
- เสร็จเมื่อ: test: enqueue ซ้ำ dedupe_key ได้แถวเดียว; rollback ของ tx หลัก = ไม่มีแถว notification (atomic)

### T4.2 Email adapter + template ไทย
- Dep: T1.1 (ขนานได้)
- ไฟล์: `src/server/adapters/email/{index,smtp,console}.ts`, `src/emails/{confirmation,reminder,cancelled,new-booking,invitation}.ts`
- ทำ: interface `EmailProvider.send({to, subject, html, text, messageId})`; SMTP (nodemailer) ชี้ Mailpit ตอน dev; template แสดงเวลาตามโซนร้านพร้อมชื่อโซน และวันที่ปี พ.ศ. ผ่าน `formatInZone` เท่านั้น; ค่านโยบายในข้อความ (เช่น "ยกเลิกฟรีก่อน N ชม.") อ่านจาก payload/policy ไม่ hardcode; escape ค่าจากผู้ใช้ทุกจุด
- เสร็จเมื่อ: unit test snapshot ของ template (มี text version, ปีเป็น พ.ศ.); เวลาในอีเมลตรงกับที่ลูกค้าเลือกในโซนที่ต่างกัน 2 โซน (US-09 AC ข้อ 3); ส่งจริงเข้า Mailpit ในเครื่องได้

### T4.3 Worker: claim, send, retry, recovery
- Dep: T4.1, T4.2
- ไฟล์: `src/server/jobs/{tick.ts,notification-worker.ts,backoff.ts}`, `worker/index.ts`, `src/app/api/cron/tick/route.ts`
- ทำ: claim ตาม query ใน schema.md; handler ตาม `kind` (โหลดนัดใน `withTenant` ของ row นั้น, เช็คสถานะก่อนส่ง); backoff exponential + jitter; เกิน `max_attempts` → `failed` พร้อม `last_error`; กู้งาน `processing` ค้าง; ล้าง `rate_limits` เก่าใน tick; `tick({ budgetMs })` หยุดหยิบงานใหม่เมื่อเกิน time budget; cron route ตาม ADR-0005 ภาคผนวก: รับ GET และ POST, ตรวจ `Authorization: Bearer {CRON_SECRET}` แบบ constant-time, ไม่รับ secret ใน query, ไม่ตั้ง `CRON_SECRET` = 503
- เสร็จเมื่อ: test (Clock ปลอม + provider ปลอม): ส่งสำเร็จ → `sent`; provider ล้มเหลว → retry ตามตาราง backoff → `failed`; `tick()` 2 ตัวพร้อมกันส่ง 1 ครั้งต่อ notification; งานค้างถูกหยิบใหม่; นัดที่ cancelled ตอนส่ง → `canceled` ไม่ส่ง; budget หมดแล้วงานที่เหลือยัง `pending`; cron route: ไม่มี/ผิด header = 401, secret ใน query ไม่ผ่าน, ไม่ตั้ง env = 503

### T4.4 Enqueue จากการจอง
- Dep: T4.1, T3.3
- ไฟล์: `src/server/modules/appointments/book.ts` (เพิ่ม)
- ทำ: ใน tx เดียวกับการจอง: `booking_confirmation` (ถึงลูกค้าทันที), `booking_reminder` (`next_attempt_at = starts_at - policy.reminderHoursBefore`, ข้ามถ้าเลยเวลาแล้ว), `booking_new_shop` (แจ้ง Owner); notification ถึงลูกค้าผ่าน helper เดียว `enqueueCustomerEmail` ที่ไม่สร้างแถวเมื่อ `customer_email IS NULL` (decisions.md รอบที่ 4) ใช้ซ้ำใน T4.7/T4.8/T5.4/T5.6a; หลัง commit เรียก `after(() => tick({ budgetMs: 5000 }))` แบบ best-effort (ADR-0005 ภาคผนวก) ใช้ helper เดียวกันในเส้นทางยกเลิก (T4.5, T4.7) และ webhook (T5.4)
- เสร็จเมื่อ: จองแล้วมี notification ถูกต้อง; ถ้า `after()` โยน error การจองยังสำเร็จและงานยังอยู่ใน outbox; หน้าจองตอบทันทีโดยไม่รออีเมล (วัดว่า request ไม่เรียก provider); จองไม่สำเร็จ (SLOT_TAKEN) ไม่มี notification; นัดไม่มีอีเมลได้เฉพาะ `booking_new_shop` ไม่มีแถวถึงลูกค้า

### T4.5 ลูกค้าดู/ยกเลิกนัดผ่านลิงก์ (US-13)
- Dep: T4.4
- ไฟล์: `src/server/modules/appointments/cancel.ts`, `src/app/b/[token]/page.tsx`, `src/server/auth/customer-link.ts`
- ทำ: verify signed link (ADR-0006) → tenant context จากแถวนัด; แสดงรายละเอียด; ยกเลิกก่อนหรือตรงเส้นตายพอดี (`now <= starts_at - policy.cancelDeadlineHours`, decisions.md รอบที่ 5) ได้ทันที, เลยเส้นตาย (`now > deadline`) แสดงนโยบายและต้องยืนยัน; การเทียบเส้นตายอยู่ใน pure function `isWithinFreeCancel({ startsAt, now, policy })` ที่ task นี้สร้าง และ `refundOnCancel` (T5.6a) เรียกใช้ซ้ำ ไม่เขียนเงื่อนไขซ้ำ; ใน tx เดียว: เปลี่ยนสถานะ + status_event + `cancelPendingForAppointment` + enqueue เมลยกเลิก (ลูกค้า+ร้าน); header `no-referrer`, `noindex`
- เสร็จเมื่อ: AC ของ US-13; slot กลับมาว่างทันที (จองใหม่ได้); ลิงก์ปลอม/ถูกแก้ได้ 404; ยกเลิกซ้ำ idempotent; test ด้วย Clock ปลอม: ตรงเส้นตายพอดี → ยกเลิกได้ทันทีไม่ต้องยืนยัน, เลยเส้นตาย 1 ms → ต้องยืนยัน

### T4.6 Dashboard: รายการและปฏิทินนัด (US-14)
- Dep: T3.1, T1.9
- ไฟล์: `src/server/modules/appointments/queries.ts`, `src/app/app/[tenantSlug]/appointments/page.tsx`, `.../calendar/page.tsx`
- ทำ: มุมมองวัน/สัปดาห์ตามโซนร้าน (วันที่ปี พ.ศ.), กรองตามพนักงาน (Owner), Staff เห็นเฉพาะของตัวเอง (decisions.md รอบที่ 2) ผ่าน `scopeAppointments(ctx)` จุดเดียวใน `queries.ts` ที่ทุก query ของนัดฝั่ง dashboard ต้องใช้ (กรอง `staff_id = ctx.staffId` เมื่อ role เป็น staff, ไม่ใช่ใน UI); Staff ที่ `ctx.staffId = null` เห็น empty state "ยังไม่ได้ผูกกับผู้ให้บริการ"; mobile-first
- เสร็จเมื่อ: AC ข้อ 1 ของ US-14; test (decisions.md รอบที่ 4: Staff ไม่เห็นนัดของช่างคนอื่น): Staff A ขอรายละเอียดนัดของ Staff B ได้ 404, รายการ/ปฏิทินของ Staff A ไม่มีนัดของ Staff B และช่างไม่มีบัญชี (ตรวจทั้งจำนวนและ id), ตัวกรองพนักงานที่ Staff ส่ง `staffId` ของคนอื่นมาไม่ทำให้เห็นเพิ่ม, Staff ที่ไม่ผูก staff เห็น 0 รายการ, นัดของช่างไม่มีบัญชีเห็นเฉพาะ Owner; endpoint รายละเอียดลงทะเบียนเป็น `appointmentScoped` และ endpoint รายการ/ปฏิทินเป็น `appointmentListScoped` ใน matrix (T1.12); ขอบวันตาม timezone ร้านถูก (นัด 00:30 ท้องถิ่นไม่หลุดวัน)

### T4.7 เปลี่ยนสถานะนัด
- Dep: T4.6, T3.2
- ไฟล์: `src/server/modules/appointments/transition.ts`, actions ในหน้า appointments
- ทำ: `completed`, `no_show`, `cancelled` (โดยร้าน → ส่งเมลแจ้งลูกค้าผ่าน `enqueueCustomerEmail` เฉพาะนัดที่มีอีเมล); บันทึก status_event (เวลา+ผู้ทำรายการ); transition ที่ผิดถูกปฏิเสธ; Staff ทำได้เฉพาะของตัวเอง (โหลดนัดผ่าน `scopeAppointments(ctx)` แล้วค่อย UPDATE แบบมีเงื่อนไขเดียวกัน ไม่ใช่โหลดด้วย id ล้วนแล้วตรวจทีหลัง)
- เสร็จเมื่อ: AC ข้อ 2-3 ของ US-14; ไม่ให้ตั้ง `completed/no_show` ก่อนเวลาเริ่มนัด (กฎที่เสนอ; ถ้าไม่เห็นด้วยแจ้ง PO); เพิ่มเข้า matrix test เป็น `appointmentScoped` (Staff เปลี่ยนสถานะนัดของ Staff อื่น = 404 และสถานะในฐานข้อมูลไม่เปลี่ยน)

### T4.8 Owner/Staff สร้างนัด phone/walk-in
- Dep: T4.6, T3.3
- ไฟล์: `src/app/app/[tenantSlug]/appointments/new/*`, `src/server/modules/appointments/book.ts` (เส้นทางที่ `source='manual'`)
- ทำ: ใช้ `bookAppointment` ตัวเดิม (กฎกันซ้ำเดียวกัน); Owner เลือกพนักงานได้ทุกคน (รวมช่างไม่มีบัญชี), Staff สร้างได้เฉพาะนัดของตัวเอง (**ตัดสินใจแล้ว** decisions.md รอบที่ 3: ฟอร์มของ Staff ล็อกช่างเป็นตัวเอง และ service ตรวจ `input.staffId === ctx.staffId` เมื่อ role เป็น staff ก่อนเปิด tx); กฎของนัดที่ร้านสร้าง (**ตัดสินใจแล้ว** decisions.md รอบที่ 4, architecture.md หัวข้อ 8): ข้าม `minNoticeMinutes`/`maxAdvanceDays` (เพิ่ม option ให้ `isSlotBookable` ข้ามเฉพาะสองกฎนี้) แต่เวลาเริ่มต้องไม่ก่อน `now` (ย้อนหลังไม่ได้, decisions.md รอบที่ 5) แต่ไม่ข้ามเวลาทำการ/พัก/วันหยุด/constraint; `confirmed` ทันทีเสมอ; บังคับชื่อ+เบอร์ อีเมล optional (ไม่มีอีเมล = ไม่มีเมลถึงลูกค้าและไม่สร้าง/ไม่แสดงลิงก์จัดการนัด); `created_by = ctx.userId`
- เสร็จเมื่อ: AC ข้อ 4 ของ US-14; test ชนกับนัดออนไลน์ถูกปฏิเสธ; จองใกล้กว่า min notice และไกลกว่า max advance สำเร็จ แต่นอกเวลาทำการ/ช่วงพัก/วันหยุด/เวลาอดีตถูกปฏิเสธ; ไม่มีอีเมลสร้างได้และไม่มี notification ถึงลูกค้า, ไม่มีเบอร์ → 422; Owner สร้างให้ช่างคนอื่นและช่างไม่มีบัญชีได้; endpoint ลงทะเบียนเป็น `staffScopedInput` ใน matrix (T1.12) ซึ่งครอบ: Staff ส่ง `staffId` ของ Staff อื่นหรือของช่างไม่มีบัญชีใน body → 403 ฝั่ง server แม้ UI ไม่แสดงตัวเลือก และไม่มีแถว appointment/notification ถูกสร้าง; `staffId` ของร้านอื่น → 404; Staff ที่ `ctx.staffId = null` สร้างนัดไม่ได้ (403)

### T4.9 หน้างานที่ล้มเหลว
- Dep: T4.3
- ไฟล์: `src/app/app/[tenantSlug]/jobs/page.tsx`, `src/server/modules/notifications/queries.ts`
- ทำ: Owner ดูรายการ `failed` (ชนิด ผู้รับ ข้อผิดพลาด จำนวนครั้ง เวลา) + ปุ่ม retry (reset เป็น `pending`); ตัวกรองสถานะ
- เสร็จเมื่อ: AC "มีหน้า/วิธีตรวจดูงานที่ล้มเหลว"; Staff เข้าไม่ได้ (matrix test); retry แล้วส่งสำเร็จได้

### T4.10 ส่งอีเมลคำเชิญผ่าน outbox
- Dep: T4.3, T1.10
- ไฟล์: `src/server/modules/memberships/service.ts` (เพิ่ม enqueue `staff_invitation`)
- เสร็จเมื่อ: สร้างคำเชิญแล้วอีเมลถึง Mailpit ผ่าน worker; ลิงก์ใช้ได้

### T4.11 Test ครบชุดของระบบแจ้งเตือน
- Dep: T4.5, T4.7, T4.3
- ไฟล์: `tests/integration/notifications/*.test.ts`
- ทำ: ยืนยันกรณี: reminder ส่งครั้งเดียวแม้ tick ซ้ำ/พร้อมกัน, ยกเลิกก่อนถึงเวลา reminder → ไม่ส่ง, ยกเลิกโดยร้าน → ลูกค้าได้เมล, เมลคงตรงเวลาท้องถิ่นของร้านที่ต่างโซน; ใช้ Mailpit API หรือ provider ปลอมที่บันทึก
- เสร็จเมื่อ: **M4 DoD**: อีเมลส่งนอก request cycle, retry ได้, ไม่ซ้ำ, ไม่ส่งนัดที่ยกเลิก, มีหน้าตรวจ failed, ใช้ sandbox เท่านั้น (production guard: ถ้า `EMAIL_PROVIDER=smtp` ชี้โฮสต์ที่ไม่ใช่ allowlist ใน dev ให้เตือน)

---

## M5: มัดจำ (Test mode) + รายงาน + ขัดเกลา (US-16, US-17)

### T5.1 Schema payments + payment_events
- Dep: M4
- ไฟล์: `src/server/db/schema/{payments,payment-events}.ts`, `drizzle/0005_payments.sql` (RLS บน payments, `payment_events` ไม่ grant ให้ `app_rw`)
- ทำ: คอลัมน์ตาม schema.md รวม `refund_reason`, `refund_required_at`, `refunded_at`, `refunded_by` และ check ของสถานะ refund (decisions.md รอบที่ 3)
- เสร็จเมื่อ: test: `unique(provider, provider_ref)`, partial unique succeeded ต่อนัด, `payment_events` เข้าไม่ได้ด้วย `app_rw`, ตั้ง `refunded` โดยไม่มี `refunded_at/refunded_by` หรือ `refund_required` โดยไม่มี `refund_reason` ถูก DB ปฏิเสธ; guard test ผ่าน

### T5.2 PaymentProvider + fake provider + หน้า checkout จำลอง
- Dep: T5.1
- ไฟล์: `src/server/adapters/payment/{index,fake}.ts`, `src/app/pay/[token]/page.tsx` (checkout จำลอง ปุ่ม "ชำระสำเร็จ/ล้มเหลว"), `src/app/api/webhooks/payments/[provider]/route.ts`
- ทำ: interface ตาม ADR-0007; fake sign webhook ด้วย HMAC และยิงเข้า endpoint จริง (ไม่ลัดตรงเข้า service) เพื่อให้เส้นทางเดียวกับ production; ตรวจ signature ไม่ผ่าน = 400
- เสร็จเมื่อ: กดชำระในหน้า fake แล้ว webhook ถูกเรียกและ verify ผ่าน; signature ปลอมถูกปฏิเสธ

### T5.3 จองแบบมีมัดจำ (hold)
- Dep: T5.2, T3.3
- ไฟล์: `src/server/modules/appointments/book.ts` (เพิ่ม), `src/server/modules/payments/service.ts`, UI `BookingForm` ต่อไปหน้า pay
- ทำ: ถ้า `deposit_minor > 0` และ `source='online'` → `pending_payment` + `hold_expires_at` (= now + `policy.holdMinutes`) + payments(pending) + redirect ไป checkout; hold แสดงเวลานับถอยหลัง; บริการไม่มีมัดจำ และนัดที่ร้านสร้างทุกกรณี (decisions.md รอบที่ 4) ข้ามขั้นตอน → `confirmed` ไม่มีแถว `payments`; ยังไม่ enqueue ยืนยัน/reminder จนกว่า confirmed
- เสร็จเมื่อ: AC ข้อ 1 และ 5 ของ US-16; slot ถูก hold กันคนอื่นจอง (test กับ constraint); availability ถือ hold ที่หมดอายุแล้วเป็นว่าง; นัดที่ร้านสร้างกับบริการมีมัดจำ → `confirmed` และไม่มี payment

### T5.4 ประมวลผล webhook แบบ idempotent
- Dep: T5.3
- ไฟล์: `src/server/modules/payments/webhook.ts` + test
- ทำ: ตาม ADR-0007: dedupe ด้วย `payment_events`, conditional UPDATE, `pending_payment → confirmed` + enqueue confirmation/reminder ใน tx เดียว, บันทึก `payments.succeeded`; ชำระหลังหมดเวลา hold (**ตัดสินใจแล้ว** decisions.md รอบที่ 2, รายละเอียด ADR-0007): ใช้ SAVEPOINT ลอง `expired → confirmed` แบบ conditional UPDATE ถ้าสำเร็จ enqueue ยืนยัน/reminder + status_event(system); ถ้าได้ `23P01` rollback ถึง SAVEPOINT แล้วตั้ง `refund_required` (`refund_reason='late_payment'`) + enqueue เมลแจ้งลูกค้าและ Owner; นัดที่ `cancelled` หรือเลยเวลาเริ่มแล้ว → ไม่ชุบ `refund_required` (**ตัดสินใจแล้ว** decisions.md รอบที่ 4)
- เสร็จเมื่อ: test: webhook ซ้ำ 5 ครั้ง/พร้อมกัน → นัด confirmed ครั้งเดียว payment 1 แถว สถานะถูก; webhook มาก่อนหน้า redirect; ชำระล้มเหลว → hold ยังหมดอายุตามปกติ; ชำระหลังหมดเวลาขณะ slot ว่าง → confirmed และมีเมลยืนยัน; slot ถูกจองแล้ว → นัดคง `expired`, `refund_required`, นัดของอีกคนไม่ถูกแตะ และ tx หลักไม่ abort (event ถูกบันทึกว่าประมวลผลแล้ว); ชุบพร้อมกับมีคนจอง slot เดียวกันพร้อมกัน → สำเร็จฝ่ายเดียว; นัด cancelled (ทั้งลูกค้าและร้านยกเลิก)/เลยเวลาเริ่ม (Clock ปลอม ตรงเวลาเริ่มพอดีถือว่าเลย) → นัดไม่เปลี่ยนสถานะ, `refund_required` + `late_payment`; event ของ payment ที่ไม่รู้จัก → 200 + log โดยไม่ crash

### T5.5 Job หมดอายุ hold
- Dep: T5.3, T4.3
- ไฟล์: `src/server/jobs/expire-holds.ts` (เรียกจาก `tick()`)
- ทำ: `UPDATE ... SET status='expired' WHERE status='pending_payment' AND hold_expires_at <= now()` + status_event(system) + cancel notification ที่รอ; ทำเป็น batch
- เสร็จเมื่อ: test ด้วย Clock ปลอม: หมดเวลา → expired และจองใหม่ได้; ไม่แตะ hold ที่ยังไม่หมด; รันซ้ำปลอดภัย

### T5.6a นโยบายคืนมัดจำเมื่อยกเลิก
- Dep: T5.4, T4.5, T4.7
- ไฟล์: `src/server/modules/payments/{policy,refund}.ts` + test, `src/server/modules/appointments/cancel.ts` และ `transition.ts` (เรียกใช้), ปรับหน้า `b/[token]`, template เมลยกเลิก
- ทำ (**ตัดสินใจแล้ว** decisions.md รอบที่ 3 และ 4, รายละเอียด ADR-0007): `refundOnCancel({ actor, startsAt, now, policy })` pure: ลูกค้ายกเลิก `now <= starts_at - cancelDeadlineHours` → คืนเต็ม (ตรงเส้นตายพอดีนับเป็นก่อนเส้นตาย, decisions.md รอบที่ 5), `now > deadline` → ไม่คืน; ร้านยกเลิก → คืนเต็มเสมอไม่ว่าเวลาใด (`shop_cancelled`) ใน tx เดียวกับการยกเลิก: `succeeded → refund_required` (+ `refund_reason`, `refund_required_at`) แบบ conditional UPDATE (UPDATE นัดก่อน payment); ไม่คืน = payment คง `succeeded`; เมลยกเลิกถึงลูกค้าบอกผลเรื่องมัดจำ (ผ่าน `enqueueCustomerEmail`) และแจ้ง Owner เมื่อมีมัดจำต้องคืน; หน้า `b/[token]` บอกก่อนยืนยันว่าจะได้คืนหรือไม่; dialog ยกเลิกของ Staff ใช้ `hasDeposit` แสดงว่าลูกค้าจะได้คืนเต็มและเจ้าของร้านเป็นผู้คืน โดยไม่แสดงยอด (decisions.md รอบที่ 5, architecture.md หัวข้อ 6)
- เสร็จเมื่อ: AC ข้อ 3 ของ US-13 ครบเมื่อมีมัดจำ; ข้อความนโยบายชัดก่อนยืนยันยกเลิก (ตัวเลขเส้นตายมาจาก `policy.cancelDeadlineHours`); กฎคืนเงินอยู่จุดเดียวใน `payments/policy.ts`; test ด้วย Clock ปลอม: ลูกค้ายกเลิกก่อนเส้นตาย 1 นาทีและตรงเส้นตายพอดี → `refund_required` (`customer_cancelled`), หลังเส้นตาย 1 ms → คง `succeeded`, `cancelDeadlineHours = 0` คืนได้จนถึงเวลาเริ่ม; ร้านยกเลิกทั้งก่อนและหลังเส้นตาย → `refund_required` (`shop_cancelled`); ยกเลิกนัด `pending_payment` → payment ไม่ถูกแตะ; ยกเลิกซ้ำไม่แตะ payment; ร้านยกเลิกนัดที่ร้านสร้าง (ไม่มี payment) สำเร็จโดยไม่ error; response/หน้าของ Staff มี `hasDeposit` แต่ไม่มีฟิลด์ยอดเงินหรือสถานะ payment (assert ที่ระดับ DTO)

### T5.6b ปุ่ม "บันทึกว่าคืนเงินแล้ว" + ตัวกรอง "ต้องคืนมัดจำ"
- Dep: T5.1, T4.6 (ขนานกับ T5.6a ได้; ข้อมูล `refund_required` สำหรับ test สร้างจาก fixture)
- ไฟล์: `src/server/modules/payments/refund.ts` (`markDepositRefunded`), หน้า appointments ของ Owner (ปุ่ม + ตัวกรอง)
- ทำ (**ตัดสินใจแล้ว** decisions.md รอบที่ 3): ปุ่มแสดงเฉพาะ payment `refund_required` พร้อมเหตุผลและยอดเงิน → `markDepositRefunded(paymentId)` ผ่าน `tenantAction({ permission: 'payments.markRefunded' })` เฉพาะ Owner: conditional UPDATE `refund_required → refunded` ตั้ง `refunded_at = now()`, `refunded_by = ctx.userId`; ตัวกรอง "ต้องคืนมัดจำ" ในรายการนัด (Owner เท่านั้น)
- เสร็จเมื่อ: Owner กด → `refunded` พร้อม `refunded_at/refunded_by`; กดซ้ำหรือพร้อมกัน 2 request → สำเร็จทั้งคู่แต่ค่า `refunded_at/refunded_by` เป็นของครั้งแรก; payment สถานะอื่น → 409 `INVALID_STATE`; endpoint ปุ่มและตัวกรองอยู่ใน matrix (T1.12): Staff → 403 สถานะไม่เปลี่ยน, ร้านอื่น → 404

### T5.7 Report queries
- Dep: M4, T5.4
- ไฟล์: `src/server/modules/reports/{queries,schema}.ts` + test
- ทำ: ตามช่วงวันที่ท้องถิ่นของร้าน (แปลงเป็นช่วง UTC ด้วย `localDayRangeUtc`): จำนวนนัดแยกสถานะ, อัตรา no-show = no_show / (completed + no_show), รายได้มัดจำ (จาก `payments.status = 'succeeded'` เท่านั้น: รวมมัดจำที่ถูกริบเพราะยกเลิกหลังเส้นตาย ไม่รวม `refund_required`/`refunded`), บริการยอดนิยม; ไม่นับ `pending_payment/expired`
- เสร็จเมื่อ: test เทียบตัวเลขกับ fixture ที่คำนวณมือ รวมนัดที่ขอบวันและร้านต่างโซน; ช่วงว่าง → ศูนย์ ไม่ error; ข้ามร้านไม่ปนกัน

### T5.8 หน้ารายงาน (US-17)
- Dep: T5.7
- ไฟล์: `src/app/app/[tenantSlug]/reports/page.tsx`
- ทำ: เลือกช่วงวันที่ (preset: วันนี้ 7 วัน 30 วัน; แสดงปี พ.ศ. แต่ส่งค่าใน URL เป็น ISO), การ์ดตัวเลข, empty state; ถ้าเวลาจำกัดเหลือ 3 ตัวเลขได้ (นัดตามสถานะ, no-show rate, รายได้มัดจำ)
- เสร็จเมื่อ: AC ของ US-17; Staff เข้า URL ตรง = 403 (matrix test)

### T5.9 (เสริม) Stripe test-mode adapter
- Dep: T5.4 (ทำเมื่อมีเวลา)
- ไฟล์: `src/server/adapters/payment/stripe.ts`
- เสร็จเมื่อ: เลือกผ่าน `PAYMENT_PROVIDER=stripe` + key test; webhook verify ด้วย Stripe signature; ผ่านชุด test เดียวกับ fake (contract test ของ interface)

### T5.10 E2E ของ happy path
- Dep: T5.4, T4.6
- ไฟล์: `tests/e2e/*.spec.ts`, `playwright.config.ts`, ขั้นตอนใน CI
- ทำ: สมัครร้าน → ตั้งบริการ/เวลา → ลูกค้าจอง (มีมัดจำ) → จ่าย (fake) → เห็นนัดใน dashboard → เมลถึง Mailpit; ใช้ `Clock`/seed ให้ deterministic
- เสร็จเมื่อ: รันใน CI เขียว

### T5.11 Hardening เบื้องต้น
- Dep: M4
- ไฟล์: `next.config.ts` (security headers/CSP), `src/server/modules/auth/*`
- ทำ: ตรวจรายการ non-functional ใน mvp-scope: validation ครบทุก endpoint สาธารณะ, rate limit login/จอง, ลิงก์ไม่ใช้ ID ลำดับ, ไม่ log PII, header (HSTS, `X-Content-Type-Options`, `Referrer-Policy`, frame-ancestors), `pnpm audit` ใน CI
- เสร็จเมื่อ: checklist ผ่าน; ส่งต่อ devsecops สแกนช่องโหว่

### T5.12 Deploy demo บน Vercel
- Dep: T5.10 (แพลตฟอร์ม: Vercel ตาม decisions.md รอบที่ 2; วิธีเรียก job ตาม ADR-0005 ภาคผนวก)
- ไฟล์: `docs/deploy.md` (อังกฤษ), `scripts/migrate.ts` (ปรับให้รันกับ DB ปลายทางได้), `.env.example` (เพิ่มตัวแปร production) ไม่ต้องมี `Dockerfile`/`vercel.json` เว้นแต่เลือก Vercel Pro cron ภายหลัง
- ทำ: (ก) Postgres serverless ฟรีที่มี `btree_gist` (เช่น Neon) ใช้ pooled connection แบบ transaction mode; รัน migration จากเครื่อง/CI (ไม่รันใน build ของ Vercel) แล้วสร้าง role `app_rw` + ตั้งรหัสผ่าน; แอปใช้ `app_rw` ส่วน system client ใช้ role เจ้าของ (2 connection string) (ข) env บน Vercel: `CRON_SECRET` (สุ่มยาว ≥ 32 byte), `LINK_SECRET`, `AUTH_SECRET`, `BOOKING_*` (ถ้าต้องการให้ demo เห็น hold หมดอายุเร็ว ตั้ง `BOOKING_HOLD_MINUTES` ต่ำได้), email sandbox (Mailtrap หรือเทียบเท่า) ไม่ส่งหาคนนอก (ค) สร้างงานใน cron-job.org: `POST https://<domain>/api/cron/tick` ทุก 1 นาที, header `Authorization: Bearer <CRON_SECRET>`, เปิดแจ้งเตือนเมื่อล้มเหลว (ง) seed ข้อมูลเดโม (จ) `docs/deploy.md` อธิบายขั้นตอนทั้งหมด, วิธีหมุน `CRON_SECRET`, วิธีสลับไป Vercel Pro cron, และวิธีตรวจเมื่อ reminder ค้าง
- เสร็จเมื่อ: เปิด URL จริงแล้วจองครบ flow (รวมมัดจำ fake); เมลยืนยันถึง sandbox ภายในไม่กี่วินาที (ผ่าน `after()`); reminder ที่ตั้งใกล้เวลา (ปรับ `BOOKING_REMINDER_HOURS_BEFORE` ชั่วคราวหรือใช้นัดทดสอบ) ถูกส่งภายใน ~1-2 นาทีจาก cron; hold หมดอายุแล้ว slot จองได้ทันที (lazy sweep) และสถานะกลายเป็น `expired` ภายใน ~1 นาที; เรียก `/api/cron/tick` โดยไม่มี header ได้ 401; log ของ Vercel ไม่มี secret หรือ PII

### T5.13 README, diagram และสื่อ demo (อังกฤษ)
- Dep: T5.12 (ขนานกับ T5.12 ได้บางส่วน)
- ไฟล์: `README.md`, `docs/images/*`, `docs/er-diagram.md` (ลิงก์/คัดลอกจาก schema.md)
- เนื้อหา: pitch 1 ย่อหน้า, ฟีเจอร์เด่น 6 ข้อที่ map กับ vision, architecture diagram (Mermaid), ER diagram, ตัวเลือกที่สำคัญ + ลิงก์ ADR (ภาษาไทย ระบุว่าเป็นไทย หรือสรุปเป็นอังกฤษ), วิธีรัน local (<= 5 คำสั่ง: clone, `docker compose up -d`, `cp .env.example .env`, `pnpm i && pnpm db:migrate && pnpm seed`, `pnpm dev` + `pnpm worker`), บัญชี demo, วิธีรัน test, สกรีนช็อตและวิดีโอสั้น, limitations/Later
- เสร็จเมื่อ: **M5 DoD**: ผู้ที่ไม่รู้จักโปรเจกต์ clone แล้วรันตาม README สำเร็จ (ให้คนอื่นหรือเครื่องสะอาดทดสอบ); ผลชำระซ้ำ/ล่าช้า/ไม่มาไม่ทำให้สถานะผิด (T5.4 test); ตัวเลขรายงานตรง และ Staff เข้าไม่ได้

---

## ภาพรวมลำดับและขนานได้

```
M1: T1.1 -> T1.2
    T1.1 -> T1.3 -> T1.4 -> T1.6 -> T1.7 -> T1.8 -> T1.9 -> T1.10 -> T1.11 -> T1.12 -> T1.13
    T1.1 -> T1.5 (ขนาน)
M2: T2.7 -> T2.8 (ขนานกับ T2.1-T2.6) -> T2.9 -> T2.10 -> T2.11
M3: T3.1 -> T3.3 -> T3.4 -> T3.5 ; T3.3 -> T3.6 -> T3.8 ; T3.2, T3.7 ขนาน
M4: T4.2 (ขนาน) ; T4.1 -> T4.3 -> T4.4 -> T4.5 ; T4.6 -> T4.7, T4.8 ; T4.9, T4.10 -> T4.11
M5: T5.1 -> T5.2 -> T5.3 -> T5.4 -> T5.5, T5.6a ; T5.1 + T4.6 -> T5.6b ; T5.7 -> T5.8 ; T5.10 -> T5.12 -> T5.13
```

ความเสี่ยงที่ต้องจับตา (ทำก่อนเมื่อมีทางเลือก): T1.4 (RLS + test role), T2.8 (slot engine/DST), T3.6 (concurrency ไม่ flaky), T4.3 (worker concurrency), T5.4 (webhook idempotent)
