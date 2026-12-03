# รายงาน DEV-004-fix1

## 1. สรุปสิ่งที่ทำ

- เพิ่ม route availability ลงใน isolation matrix
- กำหนดข้อความ validation ภาษาไทยสำหรับ `serviceId` และ `staffId` ที่ไม่ใช่ UUID
- เพิ่ม PostgreSQL integration tests สำหรับ not found, tenant isolation, ช่างที่ปิด/ไม่ได้ผูกบริการ, รูปแบบ response ของ “ใครก็ได้”, วันหยุดทั้งร้าน, เขตเวลา Auckland, query ผิด และ rate limit โดยตรึง clock ที่ `2026-12-01T00:00:00.000Z`

## 2. ไฟล์ที่สร้าง/แก้

- `tests/integration/isolation/actions-matrix.test.ts` — ลงทะเบียน route สาธารณะใน matrix
- `tests/integration/availability-route.test.ts` — เพิ่ม route integration tests ด้วย PostgreSQL จริง
- `src/i18n/th.ts` — เพิ่มข้อความ validation ภาษาไทยของ availability
- `src/server/modules/availability/schema.ts` — ใช้ข้อความไทยกับ UUID validation ทั้งสอง field
- `docs/handoff/README.md` — เปลี่ยนสถานะงานเป็น `รอ Claude ตรวจ`

## 3. ผลคำสั่งตรวจ

ใน environment นี้ไม่มี `pnpm` ใน PATH และ Corepack เขียน cache ไม่ได้ (`EPERM` ที่ `C:\Users\User\AppData\Local\node\corepack\v1`) จึงรัน executable ใน `node_modules/.bin` โดยตรง ผลจริง:

- `pnpm lint` (local ESLint equivalent): exit 0, ไม่มี output
- `pnpm typecheck` (local `tsc --noEmit` equivalent): exit 0, ไม่มี output
- `pnpm format:check` (local Prettier equivalent): `All matched files use Prettier code style!`
- `pnpm test` (local Vitest unit equivalent): `Test Files 33 passed (33)`; `Tests 593 passed (593)`
- `pnpm test:integration` (local Vitest integration equivalent): `Test Files 17 passed (17)`; `Tests 282 passed (282)`
- `pnpm test:coverage` (local Vitest coverage equivalent): exit 0; `Test Files 33 passed (33)`; `Tests 593 passed (593)`; coverage summary: Statements 34.38%, Branches 34.88%, Functions 27.31%, Lines 33.99%
- `pnpm build` (local Next.js equivalent): exit 0; optimized build compiled, TypeScript finished, static pages generated
- `pnpm seed` (local `tsx scripts/seed.ts` equivalent): `Seeded 2 shops` (suaijai, kiwi-cuts)

Targeted availability integration ก่อน full suite: `Test Files 1 passed (1)`; `Tests 7 passed (7)`.

## 4. วิธีที่ตรวจด้วยมือ

รัน production server ด้วย `next start -p 3101` และเรียกด้วย `curl.exe`:

- slug ที่ไม่มี: HTTP `404`, body `{"code":"NOT_FOUND","message":"ไม่พบข้อมูลที่ต้องการ"}`
- `serviceId=bad`: HTTP `400`, field message `กรุณาเลือกบริการหรือช่างให้ถูกต้อง`

## 5. สิ่งที่ยังไม่ได้ทำหรือไม่ได้ตรวจ

- ไม่สามารถเรียกชื่อคำสั่ง `pnpm ...` โดยตรงได้จาก environment นี้ จึงใช้ binary ใน `node_modules/.bin` ซึ่งให้ผลของคำสั่งเดียวกัน; build, integration, coverage และ seed ทำงานสำเร็จ

## 6. นอกขอบเขต / ความเสี่ยง / คำถามถึง Dev Lead

- ไม่มีงานนอกขอบเขตที่แก้ไข
- ไม่มีคำถามเพิ่มเติม
