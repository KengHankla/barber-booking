# DEV-008-fix1 — รายงานผล

## 1. สรุปสิ่งที่ทำ

- คืน predicate ของ `appointments_no_overlap` ให้กันเฉพาะ `pending_payment` และ `confirmed` พร้อมคอมเมนต์เหตุผลทางธุรกิจใน migration
- ปรับ `docs/schema.md` ให้ระบุสถานะที่กัน slot และเหตุผลที่ `no_show` ต้องเปิดทางให้ walk-in
- ปรับ integration tests สำหรับทุกสถานะ, walk-in หลัง `no_show`, และการเปลี่ยน `no_show` กลับเป็น `confirmed` เมื่อมีนัดทับ
- เพิ่ม integration test เปรียบเทียบผล DB กับ `computeSlots` จริง ครบ 6 สถานะและ hold ที่หมดอายุ โดยบันทึกข้อยกเว้นที่ DB ยังกัน hold จน job เปลี่ยนสถานะ

SQL ของ constraint:

```sql
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_no_overlap"
  EXCLUDE USING gist (
    "staff_id" WITH =,
    tstzrange("starts_at", "ends_at", '[)') WITH &&
  ) WHERE ("status" IN ('pending_payment', 'confirmed'));
```

## 2. ไฟล์ที่สร้าง/แก้

- `drizzle/0005_appointments.sql` — ปรับ exclusion predicate และอธิบายเหตุผล
- `docs/schema.md` — คืนคำอธิบายและ SQL ให้ตรงกับสองสถานะที่กิน slot
- `tests/integration/appointments-schema.test.ts` — เพิ่มกรณีสถานะ, walk-in และการเปลี่ยนสถานะย้อนกลับ
- `tests/integration/appointments-slot-engine.test.ts` — เพิ่มตาราง parity test ระหว่าง constraint กับ slot engine
- `docs/handoff/README.md` — เปลี่ยนสถานะเฉพาะแถว `DEV-008-fix1` เป็น `รอ Claude ตรวจ`

## 3. ผลคำสั่งตรวจ

เรียกผ่าน `corepack pnpm` เพราะ `pnpm` ไม่มี executable ใน PATH; ผลคือ:

- `pnpm lint` — `> eslint . --max-warnings=0` (exit code 0)
- `pnpm typecheck` — `> tsc --noEmit` (exit code 0)
- `pnpm format:check` — `All matched files use Prettier code style!`
- `pnpm test` — `Test Files  35 passed (35)`; `Tests  600 passed (600)`
- `pnpm test:integration` รอบ 1 — `Test Files  19 passed (19)`; `Tests  310 passed (310)`
- `pnpm test:integration` รอบ 2 — `Test Files  19 passed (19)`; `Tests  310 passed (310)`
- `pnpm test:coverage` — `Statements 33% (729/2209)`; `Branches 32.75% (412/1258)`; `Functions 26.92% (182/676)`; `Lines 32.66% (651/1993)`; 35 test files และ 600 tests ผ่าน
- `pnpm build` — `✓ Compiled successfully`; `Finished TypeScript`; สร้าง static pages 6/6 สำเร็จ
- `pnpm seed` — `Seeded 2 shops` (suaijai และ kiwi-cuts)
- `pnpm db:reset` — `Database reset and migrated.`

การทดสอบ integration ครั้งแรกก่อน `db:reset` พบว่า DB ยังใช้ constraint เดิมและบล็อก `completed`/`no_show`; หลัง reset ใช้ migration ปัจจุบันแล้ว integration ผ่านสองรอบติดกัน

## 4. วิธีที่ตรวจด้วยมือ

- ตรวจผลจริงผ่าน integration tests บน PostgreSQL ที่ `localhost:5432`; ไม่มีการใช้ Docker
- ผลเทียบ DB กับ engine:

| สถานะ | DB กันช่วงซ้อนหรือไม่ | Engine กันช่วงซ้อนหรือไม่ |
|---|---:|---:|
| `pending_payment` (hold ยังไม่หมดอายุ) | ใช่ | ใช่ |
| `pending_payment` (hold หมดอายุ) | ใช่* | ไม่ |
| `confirmed` | ใช่ | ใช่ |
| `completed` | ไม่ | ไม่ |
| `no_show` | ไม่ | ไม่ |
| `cancelled` | ไม่ | ไม่ |
| `expired` | ไม่ | ไม่ |

`*` เป็นข้อยกเว้นที่ตั้งใจ: partial exclusion predicate ใช้ `now()` ไม่ได้ จึงกัน hold หมดอายุไว้จนกว่าจะมี job เปลี่ยนเป็น `expired`.

ไม่ได้ตรวจหน้าเว็บด้วย browser เพราะไม่มีหน้า UI เปลี่ยนในงานนี้

## 5. สิ่งที่ยังไม่ได้ทำหรือไม่ได้ตรวจ

- ไม่ได้ทดสอบ manual UI; งานนี้เปลี่ยนเฉพาะ migration, schema docs และ integration tests

## 6. นอกขอบเขต / ความเสี่ยง / คำถามถึง Dev Lead

- ไม่แก้ `slots.ts` หรือ ADR ตาม brief
- `db:reset` ล้างและสร้าง schema ใหม่บน PostgreSQL local ตามเงื่อนไขของ brief จากนั้นรัน `seed` คืนข้อมูลเดโมแล้ว
- ไม่มีคำถามค้างถึง Dev Lead
