# Database Schema

PostgreSQL 16 ต้องการ extension: `btree_gist` (exclusion constraint ผสม `=` กับ `&&`), `citext` (อีเมล/slug ไม่สนตัวพิมพ์)
สร้างโดย Drizzle migration; ส่วน RLS, exclusion constraint, column-level grant เป็น custom SQL migration (Drizzle schema ไม่ครอบคลุม)

## 1. ข้อตกลงทั่วไป

- PK เป็น `uuid` (`gen_random_uuid()`) ไม่เปิดเผยลำดับ
- ทุกตารางข้อมูลร้านมี `tenant_id uuid not null references tenants(id)` และ `unique (tenant_id, id)` เพื่อให้ตารางอื่นอ้างด้วย **composite FK** `(tenant_id, x_id)` บังคับว่าข้อมูลที่เชื่อมกันอยู่ร้านเดียวกันในระดับ DB
- `created_at/updated_at timestamptz not null default now()`
- Enum ใช้ `text` + `CHECK` (เพิ่มค่าใหม่ง่ายกว่า pg enum)
- เงินเป็น integer หน่วยย่อย (`*_minor`, เช่น สตางค์) + `currency char(3)` ต่อร้าน ไม่ใช้ float
- Instant = `timestamptz` (เก็บ UTC); ค่าท้องถิ่น = `date`/นาทีนับจาก 00:00 (ดู ADR-0004)

## 2. ER Diagram

แสดงเฉพาะคอลัมน์สำคัญ (ตารางเต็มในหัวข้อ 3)

```mermaid
erDiagram
  tenants ||--o{ memberships : has
  users ||--o{ memberships : "belongs via"
  tenants ||--o{ invitations : has
  tenants ||--o{ staff : has
  memberships |o--o| staff : "optional login (user_id null = ไม่มีบัญชี)"
  tenants ||--o{ services : has
  staff ||--o{ staff_services : does
  services ||--o{ staff_services : "done by"
  staff ||--o{ working_hours : has
  staff ||--o{ staff_breaks : has
  tenants ||--o{ time_off : has
  staff |o--o{ time_off : "null = whole shop"
  staff ||--o{ appointments : serves
  services ||--o{ appointments : "booked as"
  appointments ||--o{ appointment_status_events : logs
  appointments ||--o{ payments : "paid by"
  appointments |o--o{ notifications : triggers
  tenants ||--o{ notifications : has

  tenants {
    uuid id PK
    citext slug UK
    text timezone "IANA"
    char3 currency
  }
  users {
    uuid id PK
    citext email UK
    text password_hash
  }
  memberships {
    uuid tenant_id FK
    uuid user_id FK
    text role "owner|staff"
  }
  invitations {
    uuid id PK
    uuid tenant_id FK
    citext email
    text role
    timestamptz expires_at
    timestamptz accepted_at
  }
  staff {
    uuid id PK
    uuid tenant_id FK
    uuid user_id FK "nullable"
    text display_name
    bool active
  }
  services {
    uuid id PK
    uuid tenant_id FK
    int duration_minutes
    int price_minor
    int deposit_minor
    bool active
  }
  staff_services {
    uuid staff_id FK
    uuid service_id FK
  }
  working_hours {
    uuid id PK
    uuid staff_id FK
    smallint weekday "1-7 ISO"
    int start_minute
    int end_minute
  }
  staff_breaks {
    uuid id PK
    uuid staff_id FK
    smallint weekday
    int start_minute
    int end_minute
  }
  time_off {
    uuid id PK
    uuid staff_id FK "nullable"
    date start_date
    date end_date
  }
  appointments {
    uuid id PK
    uuid tenant_id FK
    uuid staff_id FK
    uuid service_id FK
    timestamptz starts_at
    timestamptz ends_at
    text status
    timestamptz hold_expires_at
    citext customer_email
  }
  appointment_status_events {
    uuid id PK
    uuid appointment_id FK
    text from_status
    text to_status
    text actor_type
  }
  payments {
    uuid id PK
    uuid appointment_id FK
    text provider
    text provider_ref
    int amount_minor
    text status
  }
  payment_events {
    uuid id PK
    text provider
    text event_id "unique with provider"
  }
  notifications {
    uuid id PK
    uuid tenant_id FK
    uuid appointment_id FK "nullable"
    text kind
    text dedupe_key UK
    text status
    timestamptz next_attempt_at
  }
  rate_limits {
    text key PK
    timestamptz window_start PK
    int count
  }
```

## 3. รายละเอียดตาราง

ย่อ: **RLS** = เปิด row-level security ด้วย policy ตาม tenant; **SYS** = เข้าถึงผ่าน system client เท่านั้น (`app_rw` ไม่มีสิทธิ์)

### tenants (RLS: `id = current tenant`)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| slug | citext unique not null | regex `^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$`; คำสงวนตรวจในแอป (ค่าคงที่เดียว + test) |
| name | text not null | |
| timezone | text not null | IANA; ตรวจกับ `Intl.supportedValuesOf('timeZone')` ตอนบันทึก |
| currency | char(3) not null default 'THB' | |
| created_at, updated_at | timestamptz | |

**ค่านโยบายเวลา (hold, reminder, เส้นตายยกเลิก, จองล่วงหน้าขั้นต่ำ/สูงสุด, slot step) ไม่อยู่ในฐานข้อมูลใน MVP** เป็นค่ากลางทั้งระบบใน app config (`server/config/booking-policy.ts`, architecture.md หัวข้อ 10.1) ตาม decisions.md รอบที่ 2 ค่าที่ต้องคงที่ต่อการจองถูกบันทึกเป็น instant บนแถวที่เกี่ยวข้องอยู่แล้ว (`appointments.hold_expires_at`, `notifications.next_attempt_at`) ทางย้ายเป็นค่าต่อร้านอยู่ในหัวข้อ 7

### users (SYS + อ่านจำกัดผ่าน RLS)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| email | citext unique not null | |
| name | text not null | |
| password_hash | text not null | argon2id; `app_rw` ไม่มี column privilege |
| created_at | timestamptz | |

`users` ไม่มี `tenant_id` เพราะคนเดียวเป็นสมาชิกได้หลายร้าน; `app_rw` อ่านได้เฉพาะคอลัมน์ `id,email,name` ของ user ที่เป็นสมาชิกของ tenant ปัจจุบัน (policy ผ่าน `memberships`)

### memberships (RLS)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| tenant_id | uuid FK | |
| user_id | uuid FK users | |
| role | text not null | check in ('owner','staff') |
| created_at | timestamptz | |

Constraint: `unique (tenant_id, user_id)` (เป็นเป้าของ composite FK จาก `staff`); index `(user_id)` (หาร้านทั้งหมดของ user) ลบ membership แล้วแถว `staff` ที่ผูกอยู่ยังอยู่ แต่ `user_id` ถูกตั้งเป็น NULL (ดู staff) กฎ "ต้องมี Owner อย่างน้อย 1 คน" บังคับใน service ภายใน transaction ที่ lock แถว tenant (`SELECT ... FOR UPDATE`) เพื่อกัน 2 คำขอลบ Owner พร้อมกัน

### invitations (RLS)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | ลิงก์ = id + HMAC (ADR-0006) |
| tenant_id | uuid FK | |
| email | citext not null | |
| role | text not null | |
| invited_by | uuid FK users | |
| expires_at | timestamptz not null | ค่าเริ่มต้น 7 วัน |
| accepted_at, revoked_at | timestamptz null | |

Partial unique `(tenant_id, email) WHERE accepted_at IS NULL AND revoked_at IS NULL` (เชิญซ้ำไม่ได้ ต้องเพิกถอนก่อน) การรับคำเชิญทำใน transaction: `UPDATE ... SET accepted_at=now() WHERE id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>now()` ต้องได้ 1 แถว (กันใช้ซ้ำ) ขั้นตอนนี้ไม่มี tenant context จึงใช้ system client แล้วจึงสร้าง membership

### staff (RLS)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| tenant_id | uuid FK | |
| user_id | uuid **null** | บัญชี login ถ้ามี; NULL = ช่างที่ไม่มีบัญชี (decisions.md รอบที่ 2) |
| display_name | text not null | แสดงหน้าจอง |
| active | bool not null default true | ปิดแล้วไม่ถูกเสนอ แต่นัดเดิมคงอยู่ |
| sort_order | int not null default 0 | |

Constraint: `unique (tenant_id, id)`; partial unique `(tenant_id, user_id) WHERE user_id IS NOT NULL` (1 บัญชีผูกได้ 1 ผู้ให้บริการต่อร้าน); FK `(tenant_id, user_id) → memberships(tenant_id, user_id) ON DELETE SET NULL (user_id)` (PG15+; ตั้ง NULL เฉพาะ `user_id` ไม่แตะ `tenant_id` ที่ NOT NULL)

**แยก "ผู้ให้บริการ" (staff) ออกจาก "ผู้ใช้ระบบ" (users/memberships)** เพราะช่างที่ไม่มีบัญชีต้องเป็นผู้ให้บริการได้:
- Owner เพิ่มช่างได้ทันทีโดยสร้างแถว `staff` (`user_id = NULL`) ไม่ต้องผ่าน invitation และไม่ต้องมีอีเมล ตาราง `staff` จึงไม่มีคอลัมน์อีเมล/รหัสผ่าน
- ภายหลังถ้าช่างต้องการ login: Owner เชิญด้วย role `staff` (ได้ membership) แล้วผูก `staff.user_id` กับ membership นั้น
- FK เป็นแบบ MATCH SIMPLE (ค่าเริ่มต้น) แถวที่ `user_id IS NULL` จึงไม่ถูกตรวจ FK; แถวที่มีค่าต้องเป็นสมาชิกร้านเดียวกัน (กันผูก user ของร้านอื่น)
- ลบสมาชิก/ผู้ใช้ออกจากร้าน → `staff.user_id` เป็น NULL อัตโนมัติ ผู้ให้บริการและนัดเดิมคงอยู่ (ไม่ใช้ CASCADE เพราะจะลบประวัตินัดตาม)
- `appointments.staff_id` ชี้ `staff` เสมอ ไม่ชี้ `users` ดังนั้นการมี/ไม่มีบัญชีไม่กระทบการจองหรือ exclusion constraint
- สิทธิ์ "Staff จัดการเฉพาะนัดของตัวเอง" อาศัยการ resolve `staff.user_id = ctx.userId` (architecture.md หัวข้อ 6)

### services (RLS)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| tenant_id | uuid FK | |
| name | text not null | |
| duration_minutes | int not null | check between 5 and 480 |
| price_minor | int not null | check >= 0 |
| deposit_minor | int not null default 0 | check `0 <= deposit_minor <= price_minor` (0 = ไม่ต้องมัดจำ) |
| active | bool not null default true | |
| sort_order | int | |

`unique (tenant_id, id)`

### staff_services (RLS)
`tenant_id, staff_id, service_id`; PK `(staff_id, service_id)`; FK composite `(tenant_id, staff_id)`, `(tenant_id, service_id)`

### working_hours (RLS) — เวลาทำการรายสัปดาห์ต่อพนักงาน
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| tenant_id, staff_id | uuid | composite FK |
| weekday | smallint | 1=จันทร์ ... 7=อาทิตย์ (ISO) |
| start_minute, end_minute | int | นาทีจาก 00:00 ท้องถิ่น; `check 0 <= start < end <= 1440` |

Exclusion: `EXCLUDE USING gist (staff_id WITH =, weekday WITH =, int4range(start_minute, end_minute) WITH &&)` กะซ้อนทับกันไม่ได้ มีได้หลายแถวต่อวัน (split shift) วันที่ไม่มีแถว = ปิด

### staff_breaks (RLS) — ช่วงพักประจำสัปดาห์
โครงเหมือน `working_hours` (exclusion แบบเดียวกัน) การตรวจว่า "ช่วงพักอยู่ในเวลาทำการ" ข้ามแถวจึงทำใน service (US-07) และ slot engine ตัดช่วงพักออกจากกะเสมอ ไม่พึ่งว่าข้อมูลสะอาด

### time_off (RLS) — วันหยุด/ลา
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id, tenant_id | uuid | |
| staff_id | uuid null | NULL = หยุดทั้งร้าน; composite FK เมื่อไม่ null |
| start_date, end_date | date | วันที่ท้องถิ่นของร้าน inclusive; `check end_date >= start_date` |
| reason | text null | |

Index `(tenant_id, start_date, end_date)` (ช่วงหยุดมีน้อยแถว ไม่ต้อง gist)

### appointments (RLS) — หัวใจของระบบ
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id | uuid PK | |
| tenant_id | uuid FK | |
| reference_code | text not null | 8 ตัวอักษร Crockford base32 ให้ลูกค้าอ้างอิง |
| service_id, staff_id | uuid | composite FK; ห้ามลบ (ใช้ `active=false`) |
| starts_at, ends_at | timestamptz not null | `check ends_at > starts_at` |
| status | text not null | `pending_payment`, `confirmed`, `completed`, `no_show`, `cancelled`, `expired` |
| hold_expires_at | timestamptz null | `check (status <> 'pending_payment' OR hold_expires_at IS NOT NULL)`; = เวลาจอง + `holdMinutes` จาก app config คำนวณครั้งเดียวตอนสร้าง |
| service_name, duration_minutes, price_minor, deposit_minor, currency | | **snapshot** ณ เวลาจอง กันราคา/ชื่อบริการเปลี่ยนแล้วรายงานเพี้ยน |
| customer_name | text not null | |
| customer_email | citext null | บังคับเมื่อ `source='online'`; นัดที่ร้านสร้างไม่บังคับ (decisions.md รอบที่ 4) null = ไม่มีเมลถึงลูกค้าและไม่มีลิงก์จัดการนัด |
| customer_phone | text null | บังคับเมื่อ `source='manual'` (decisions.md รอบที่ 4) |
| customer_timezone | text null | โซนของ browser ลูกค้า (ใช้แสดงในอีเมลเสริม) |
| source | text not null | check in ('online','manual') |
| created_by | uuid null FK users | null = ลูกค้าจองเอง |
| link_version | int not null default 0 | เพิ่มเพื่อเพิกถอนลิงก์ลูกค้า |
| idempotency_key | text null | กัน double-submit |
| created_at, updated_at | timestamptz | |

Constraints และ index:
- **`appointments_no_overlap`** (หัวข้อ 4)
- `unique (tenant_id, id)`, `unique (tenant_id, reference_code)`
- partial unique `(tenant_id, idempotency_key) WHERE idempotency_key IS NOT NULL`
- index `(tenant_id, starts_at)` สำหรับ dashboard/รายงาน, `(tenant_id, staff_id, starts_at)` สำหรับ availability + มุมมองของ Staff
- partial index `(hold_expires_at) WHERE status = 'pending_payment'` สำหรับ job หมดอายุ
- composite FK `(tenant_id, staff_id)`, `(tenant_id, service_id)`
- `check (source <> 'online' OR customer_email IS NOT NULL)`, `check (source <> 'manual' OR customer_phone IS NOT NULL)`
- `check (source <> 'manual' OR status <> 'pending_payment')` นัดที่ร้านสร้างไม่มีมัดจำ/hold (decisions.md รอบที่ 4)

State machine (บังคับในแอป `appointment-state.ts` pure function + test; DB กันเฉพาะค่าที่เป็นไปได้):

```
pending_payment -> confirmed | expired | cancelled
confirmed       -> completed | no_show | cancelled
expired         -> confirmed          (ชำระล่าช้าและ slot ยังว่างเท่านั้น, ผ่าน payment handler; ตัดสินใจแล้ว decisions.md รอบที่ 2, ADR-0007)
completed, no_show, cancelled = สถานะปลายทาง
```

### appointment_status_events (RLS) — ประวัติสถานะ (ตอบ AC "บันทึกเวลา/ผู้ทำรายการ" ของ US-14)
`id, tenant_id, appointment_id (composite FK), from_status null, to_status, actor_type ('customer'|'user'|'system'), actor_user_id null, created_at`; append-only; index `(appointment_id, created_at)`

### payments (RLS)
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id, tenant_id | uuid | |
| appointment_id | uuid | composite FK |
| provider | text | 'fake' \| 'stripe' |
| provider_ref | text not null | เช่น checkout session id |
| amount_minor, currency | | จาก snapshot ของนัด |
| status | text | `pending`, `succeeded`, `failed`, `refund_required`, `refunded` |
| paid_at | timestamptz null | |
| refund_reason | text null | check in (`late_payment`, `customer_cancelled`, `shop_cancelled`); ตั้งพร้อมกับเข้าสถานะ `refund_required` ใช้แสดงเหตุผลในหน้านัดของ Owner และเลือกข้อความเมล (decisions.md รอบที่ 3, ADR-0007) |
| refund_required_at | timestamptz null | เวลาที่ระบบตั้ง `refund_required` |
| refunded_at | timestamptz null | เวลาที่ Owner กด "บันทึกว่าคืนเงินแล้ว" |
| refunded_by | uuid null FK users | Owner ที่กด; ไม่ใช้ `ON DELETE SET NULL` (ขัด check ด้านล่าง) MVP ไม่มีการลบ user |

Constraints:
- `unique (provider, provider_ref)`; partial unique `(appointment_id) WHERE status = 'succeeded'` (ชำระสำเร็จซ้ำกี่ครั้งก็ได้ 1 แถว)
- `check (status NOT IN ('refund_required','refunded') OR (refund_reason IS NOT NULL AND refund_required_at IS NOT NULL))`
- `check (status <> 'refunded' OR (refunded_at IS NOT NULL AND refunded_by IS NOT NULL))`
- partial index `(tenant_id, refund_required_at) WHERE status = 'refund_required'` สำหรับตัวกรอง "ต้องคืนมัดจำ" ในหน้านัดของ Owner

State machine ของ payment (บังคับในแอปด้วย conditional UPDATE `WHERE status = <สถานะต้นทาง>` ทุก transition; เหตุผลและกฎเส้นตายอยู่ใน ADR-0007):

```
pending         -> succeeded | failed | refund_required   (refund_required = ชำระล่าช้าแต่ชุบนัดไม่ได้: slot ไม่ว่าง,
                                      นัดถูกยกเลิกแล้ว หรือเลยเวลาเริ่มนัด; reason late_payment, decisions.md รอบที่ 2 และ 4)
succeeded       -> refund_required   (ลูกค้ายกเลิกก่อนเส้นตายยกเลิกฟรี: customer_cancelled, decisions.md รอบที่ 3;
                                      ร้านยกเลิกไม่ว่าเวลาใด: shop_cancelled, decisions.md รอบที่ 4)
                                      ลูกค้ายกเลิกหลังเส้นตาย (now > deadline) = คง succeeded (ไม่คืน);
                                      ตรงเส้นตายพอดีนับเป็นก่อนเส้นตาย, decisions.md รอบที่ 5
refund_required -> refunded          (Owner กด "บันทึกว่าคืนเงินแล้ว" เท่านั้น; กดซ้ำ = no-op สำเร็จ)
failed, refunded = สถานะปลายทาง
```

### payment_events (SYS) — inbox ของ webhook
`id, provider, event_id, payload jsonb, received_at, processed_at`; **`unique (provider, event_id)`** ใช้ `INSERT ... ON CONFLICT DO NOTHING` เพื่อ dedupe: เหตุการณ์ซ้ำจะไม่ถูกประมวลผลซ้ำ ไม่มี `tenant_id` เพราะ webhook ยังไม่รู้ร้านจนกว่าจะ lookup `payments.provider_ref`

### notifications (RLS) — outbox/คิวงาน
| คอลัมน์ | ชนิด | หมายเหตุ |
|---|---|---|
| id, tenant_id | uuid | |
| appointment_id | uuid null | composite FK; null สำหรับ invitation |
| kind | text | `booking_confirmation`, `booking_reminder`, `booking_cancelled_customer`, `booking_cancelled_shop`, `booking_new_shop`, `staff_invitation` |
| recipient_email | citext not null | นัดที่ `customer_email IS NULL` ไม่สร้างแถวถึงลูกค้าเลย (ไม่ใช่สร้างแล้ว cancel) |
| payload | jsonb not null | ข้อมูลที่ template ต้องใช้ (อย่าใส่ข้อมูลเกินจำเป็น) |
| dedupe_key | text not null | เช่น `reminder:{appointmentId}`; `unique (tenant_id, dedupe_key)` |
| status | text | `pending`, `processing`, `sent`, `failed`, `canceled` |
| next_attempt_at | timestamptz not null | เวลาที่ถึงกำหนดส่ง (reminder = start - `reminderHoursBefore` จาก app config ณ เวลา enqueue) |
| attempts, max_attempts | int | default 0 / 5 |
| locked_at | timestamptz null | ใช้กู้งานที่ worker ตายกลางทาง |
| last_error | text null | |
| sent_at | timestamptz null | |
| created_at, updated_at | | |

Index: partial `(next_attempt_at) WHERE status IN ('pending','processing')` สำหรับ claim; `(tenant_id, status, updated_at)` สำหรับหน้า failed jobs; `(appointment_id)` สำหรับ cancel เมื่อยกเลิกนัด

Claim query:
```sql
UPDATE notifications SET status='processing', locked_at=now(), attempts=attempts+1
WHERE id IN (
  SELECT id FROM notifications
  WHERE (status='pending' AND next_attempt_at <= now())
     OR (status='processing' AND locked_at < now() - interval '5 minutes')
  ORDER BY next_attempt_at
  LIMIT 20 FOR UPDATE SKIP LOCKED)
RETURNING *;
```
Worker ใช้ system client ข้าม tenant (ข้อมูลเดียวกัน แต่ตอนดึงข้อมูลนัดมา render ใช้ `withTenant` ของ row นั้น)

### rate_limits (SYS, UNLOGGED)
`key text, window_start timestamptz, count int`; PK `(key, window_start)`; ใช้ `INSERT ... ON CONFLICT DO UPDATE SET count = count + 1 RETURNING count` แบบ fixed window; key เช่น `login:{ip}:{email}`, `book:{ip}:{slug}`; ลบแถวเก่าใน `tick()` ข้อจำกัด: fixed window ปล่อย burst ได้ 2 เท่าที่ขอบหน้าต่าง ยอมรับได้สำหรับ MVP

## 4. กันจองซ้ำต่อพนักงานในระดับฐานข้อมูล

### Constraint

```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;

ALTER TABLE appointments ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (
    staff_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  )
  WHERE (status IN ('pending_payment', 'confirmed'));
```

### ทำไมต้องเป็นแบบนี้

ปัญหาคือ race condition แบบ check-then-act: สองคำขอต่างอ่านว่า "ช่วงนี้ว่าง" แล้วต่างก็ INSERT โค้ดฝั่งแอป (SELECT ก่อนแล้ว INSERT) กันไม่ได้ภายใต้ READ COMMITTED เพราะไม่มีใครเห็น row ของอีกฝ่ายที่ยังไม่ commit ส่วน `UNIQUE(staff_id, starts_at)` กันได้แค่เริ่มพร้อมกันเป๊ะ ไม่กันนัด 10:00-11:00 กับ 10:30-11:30 ที่ซ้อนบางส่วน Exclusion constraint คือ "unique ของความสัมพันธ์ overlap" ที่ฐานข้อมูลบังคับให้แบบ atomic ทุกเส้นทางที่เขียนตาราง (จองออนไลน์, owner สร้างให้, job ชุบนัด, SQL ที่รันมือ)

### ทำงานอย่างไร

1. GiST index เก็บ (staff_id, ช่วงเวลา) ของแถวที่เข้าเงื่อนไข `WHERE`
2. ตอน INSERT/UPDATE PostgreSQL ค้นหาแถวที่ `staff_id` เท่ากัน **และ** ช่วงเวลา overlap ผ่าน index ถ้าพบจะ error `23P01 exclusion_violation`
3. ถ้าอีก transaction หนึ่งกำลัง insert แถวที่ชนกันและยังไม่ commit ตัวหลังจะ **รอ** จนอีกฝ่าย commit (แล้ว fail) หรือ rollback (แล้วสำเร็จ) จึงได้ผล "สำเร็จ 1 เสมอ" โดยไม่ต้องมี lock ในแอป
4. แอปจับ `23P01` (ตรวจ `constraint = 'appointments_no_overlap'`) แล้วแปลเป็น `SLOT_TAKEN`

INSERT ที่ช่วงเวลาทับกันอาจเจอ `40P01` เมื่อแต่ละ transaction รอ index entry ของอีกฝ่าย
การจองออนไลน์ใช้ `ON CONFLICT ON CONSTRAINT appointments_no_overlap DO NOTHING` ให้ PostgreSQL จัดการการแข่งขันบน constraint นี้
การจองออนไลน์ rollback ถึง savepoint แล้วลองช่างคนเดิมอีกไม่เกิน 3 ครั้ง
หากยังชน deadlock จะถือว่า slot ของช่างคนนั้นถูกจองแล้ว และคำขอแบบ “ใครก็ได้” จะลองช่างคนถัดไป

### รายละเอียดที่ต้องรู้

- **`'[)'` half-open**: 10:00-11:00 กับ 11:00-12:00 ติดกันได้ ไม่ถือว่าชน
- **`WHERE` กรองสถานะ**: มีเพียง `pending_payment` และ `confirmed` ที่กัน slot; `completed`, `no_show`, `cancelled` และ `expired` ไม่กัน slot เพื่อให้ช่างรับ walk-in หลัง no-show ได้ แม้อยู่ในช่วงเวลานัดเดิม
- **Hold ที่หมดอายุยังกัน slot จนกว่า job จะเปลี่ยนเป็น `expired`** เพราะ constraint อ้าง `now()` ไม่ได้ (predicate ต้อง immutable) แก้โดย (ก) `tick()` sweep ทุก ~5 วินาที (ข) ตอนจองทำ lazy sweep ใน tx เดียวกันก่อน INSERT: `UPDATE appointments SET status='expired' WHERE staff_id=$1 AND status='pending_payment' AND hold_expires_at <= now() AND tstzrange(starts_at,ends_at) && $range` (ค) query availability มองว่า hold ที่หมดอายุแล้วคือว่าง
- **การชุบนัดที่ชำระล่าช้า** (`expired → confirmed`) เป็น UPDATE ที่เข้า constraint อีกครั้ง ถ้ามีคนจองไปแล้วจะได้ `23P01` และ payment ถูกตั้งเป็น `refund_required` โดยไม่ต้องเขียนตรรกะตรวจเอง
- **"ใครก็ได้"**: แอปเรียงลำดับ staff ที่ว่าง ลอง INSERT ทีละคน เจอ `23P01` ให้ลองคนถัดไป (ใช้ SAVEPOINT หรือ tx ย่อยเพื่อไม่ให้ tx หลัง abort)
- ไม่มี buffer ระหว่างนัดใน MVP (ถ้าต้องการ ให้บวกเข้าช่วงที่ตรวจ ไม่ต้องแก้ constraint)
- การทดสอบ (T3.1, T3.6): ชนบางส่วน, ติดกัน, สถานะ cancelled, ต่างพนักงาน, และ N คำขอขนานบน connection จริงจำนวนรอบมาก ต้องสำเร็จ 1 เสมอ

## 5. RLS และสิทธิ์ (custom migration)

```sql
-- role ที่แอปใช้ ไม่ใช่เจ้าของตาราง และไม่มี BYPASSRLS
CREATE ROLE app_rw LOGIN PASSWORD '...' NOBYPASSRLS;

-- ต่อทุกตารางที่มี tenant_id (สร้างด้วย helper ใน migration เพื่อไม่ลืม)
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON appointments
  USING      (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT, UPDATE, DELETE ON appointments TO app_rw;

-- users: อ่านเฉพาะคอลัมน์ปลอดภัยของสมาชิกในร้านปัจจุบัน
GRANT SELECT (id, email, name) ON users TO app_rw;
-- payment_events, rate_limits: ไม่ GRANT ให้ app_rw
-- appointment_status_events, notifications ใน RLS เหมือนกัน; status_events ไม่ GRANT UPDATE/DELETE (append-only)
```

ตารางที่มี `tenant_id` ทุกตาราง (ยกเว้น SYS) ต้องมี RLS: guard test ใน CI ตรวจให้อัตโนมัติ (architecture.md หัวข้อ 5)

## 6. Query สำคัญและ index ที่รองรับ

| Query | Index |
|---|---|
| availability: นัดที่ occupy ของ staff X ในช่วงวัน D | GiST ของ exclusion constraint + `(tenant_id, staff_id, starts_at)` |
| dashboard รายวัน/สัปดาห์ | `(tenant_id, starts_at)` (+ filter `staff_id` ของ Staff) |
| รายงานช่วงวันที่ | `(tenant_id, starts_at)`; ถ้าช้าค่อยเพิ่ม `(tenant_id, status, starts_at)` |
| sweep hold | partial index บน `hold_expires_at` |
| claim notification | partial index `next_attempt_at` |
| หาร้านทั้งหมดของ user | `memberships(user_id)` |
| หน้าสาธารณะ resolve slug | unique index `tenants(slug)` |

## 7. การออกแบบให้เปลี่ยนภายหลังได้

| ถ้าเปลี่ยน | ผลกระทบกับ schema |
|---|---|
| บริการหลายอย่างต่อนัด | เพิ่ม `appointment_items`; เดิมคือ 1:1 กับ appointment (snapshot อยู่บน appointment) |
| ความจุร้าน/ห้อง แทนต่อพนักงาน | เปลี่ยน resource ใน exclusion จาก `staff_id` เป็น `resource_id` |
| Reschedule | UPDATE `starts_at/ends_at` ใน tx เดียว; constraint ครอบอยู่แล้ว |
| หลายสาขา | เพิ่ม `branch_id` ใต้ tenant (breaking กลาง) ตามที่ backlog L-10 ระบุ |
| ตารางลูกค้า/บัญชีลูกค้า | แยก `customers` จากคอลัมน์ `customer_*` ด้วย migration ข้อมูล |
| Audit log | ขยายจาก `appointment_status_events` |
| ค่านโยบายเวลาต่อร้าน (Later) | เพิ่มตาราง `tenant_booking_policies (tenant_id PK/FK, hold_minutes, reminder_hours_before, cancel_deadline_hours, min_notice_minutes, max_advance_days, slot_step_minutes ทุกคอลัมน์ nullable + check ช่วงเดียวกับ config)` เปิด RLS; NULL = ใช้ค่ากลาง; เปลี่ยน implementation ของ `getBookingPolicy(tenantId)` ให้ merge override ไม่ต้องแก้ตารางเดิมหรือ domain; ถ้าต้องการให้เส้นตายยกเลิกคงที่ต่อนัด ให้เพิ่ม `appointments.cancel_deadline_at` ตอนนั้น |
