# รายงาน DEV-004-fix2

## 1. สรุปสิ่งที่ทำ

- เพิ่มการตรวจ query key ซ้ำสำหรับ `serviceId`, `staffId`, `date` ก่อน parse และตอบ HTTP 400 พร้อม `VALIDATION` และข้อความภาษาไทยของ field ที่ซ้ำ
- คงพฤติกรรมละทิ้ง query key ที่ไม่รู้จัก เช่น `utm_source`
- บันทึก error ที่ไม่ใช่ `AppError` ผ่าน pino โดยใส่ slug และ route เท่านั้น; response ยังคงเป็น error ทั่วไป
- แทนที่ `it.fails` ด้วย integration tests สำหรับ unknown key, duplicate keys ทั้งสาม field และการบันทึก unexpected error

## 2. ไฟล์ที่สร้าง/แก้

- `src/app/api/public/[slug]/availability/route.ts` — ตรวจ key ซ้ำและ log unexpected errors
- `src/i18n/th.ts` — เพิ่มข้อความ validation แยกสำหรับ query field ที่ซ้ำ
- `tests/integration/availability-route.test.ts` — เพิ่มกรณีทดสอบตาม brief รวม assertions ว่า log ไม่เก็บ query หรือ IP
- `docs/handoff/README.md` — อัปเดตสถานะงาน
- `docs/handoff/reports/DEV-004-fix2.md` — รายงานนี้

## 3. ผลคำสั่งตรวจ

- `pnpm lint` — ผ่าน (`eslint . --max-warnings=0`, exit code 0)
- `pnpm typecheck` — ผ่าน (`tsc --noEmit`, exit code 0)
- `pnpm format:check` — ผ่าน (`All matched files use Prettier code style!`)
- `pnpm test` — ผ่าน: 33 files, 593 tests
- `pnpm test:integration` — ผ่าน: 17 files, 296 tests
- `pnpm test:coverage` — ผ่าน: 33 files, 593 tests; statements 34.21%, branches 34.62%, functions 27.22%, lines 33.8%
- `pnpm build` — ผ่าน (`Next.js 16.4.6`, optimized production build สำเร็จ)
- `pnpm seed` — ผ่าน (`Seeded 2 shops`)

หมายเหตุ: เรียกทุกคำสั่งผ่าน `corepack pnpm` เพราะ `pnpm` ไม่มีใน PATH; กำหนด Corepack cache ไว้ใน `%TEMP%` เพื่อไม่ให้ cache เข้า workspace

## 4. วิธีที่ตรวจด้วยมือ และผล

- เริ่ม `pnpm start -p 3101` สำเร็จที่ `http://localhost:3101`; อ่าน output ตอนเริ่มแล้วไม่พบ error และหยุดเฉพาะ process ที่เริ่มบนพอร์ต 3101
- `curl` ส่ง `serviceId` ซ้ำ: ได้ HTTP 400
- `curl` ส่ง `utm_source` พร้อม service UUID ที่ไม่มีใน seed: ได้ HTTP 404 จึงยืนยันว่า unknown query key ไม่ทำให้เป็น HTTP 400; ไม่ได้ยืนยัน response 200 สำหรับ service ที่มีอยู่จริงผ่าน curl
- Integration test เปรียบเทียบ response ระหว่างคำขอปกติกับคำขอที่มี `utm_source` สำหรับ service fixture ที่มีอยู่ และทดสอบ field ซ้ำครบทั้งสาม field

## 5. สิ่งที่ยังไม่ได้ทำหรือไม่ได้ตรวจ

- ไม่ได้ทำ manual curl ด้วย service UUID ที่มีอยู่จริง; พฤติกรรม unknown key สำหรับ service ที่มีอยู่ตรวจผ่าน integration test
- ไม่ได้ตรวจ coverage ของ integration tests เพราะ `test:coverage` ใน package script รันเฉพาะ unit project

## 6. นอกขอบเขต / ความเสี่ยง / คำถามถึง Dev Lead

- ไม่มีการเปลี่ยนแปลงนอก brief
- ไม่มีคำถามเพิ่มเติม
