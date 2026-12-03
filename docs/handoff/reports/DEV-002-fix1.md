# รายงาน DEV-002-fix1

## 1. สรุปสิ่งที่ทำ

- แก้หน้า dashboard `/app` และ `/app/[tenantSlug]` ให้ไม่ใช้ antd sub-component (`Typography.*`) ใน Server Component โดยใช้ semantic HTML แทน
- เพิ่ม unit test ตรวจ `.tsx` ใน `src/` ที่ import antd และใช้ JSX member component โดยไม่มี `'use client'` พร้อมกรณีทดสอบ Client Component และ HTML ปกติ
- ใส่คอมเมนต์ที่หายไปกลับครบ 5 จุดตามข้อความใน brief และแก้ path ของ forbidden page ในคอมเมนต์ `tenant-context.ts`

## 2. ไฟล์ที่สร้าง/แก้ (พร้อมเหตุผลสั้นๆ)

- `src/app/app/[tenantSlug]/page.tsx` — เปลี่ยน Typography เป็น `<h1>` และ `<p>` เพื่อไม่ให้ Server Component render client reference ที่ไม่มี property ย่อย
- `src/app/app/page.tsx` — เปลี่ยน Typography เป็น semantic HTML เช่นเดียวกัน
- `tests/unit/antd-server-components.test.ts` — ป้องกันการนำ antd sub-component กลับมาใช้ใน Server Component
- `src/app/(auth)/login/LoginForm.tsx` — คืนคอมเมนต์ safe callback path และ countdown
- `src/app/(auth)/signup/SignupForm.tsx` — คืนคอมเมนต์ slug suggestion และ debounced check
- `src/app/app/forbidden.tsx` — คืนคอมเมนต์อ้าง E403
- `src/server/auth/tenant-context.ts` — แก้ path เป็น `app/app/forbidden.tsx`
- `docs/handoff/README.md` — เปลี่ยนเฉพาะสถานะ DEV-002-fix1 เป็น `รอ Claude ตรวจ`
- `docs/handoff/reports/DEV-002-fix1.md` — รายงานผลตาม brief

## 3. ผลคำสั่งตรวจ

- `pnpm lint` — `eslint . --max-warnings=0` สำเร็จ (เรียกผ่าน `corepack pnpm` เนื่องจากไม่มี `pnpm` ใน PATH)
- `pnpm typecheck` — `tsc --noEmit` สำเร็จ
- `pnpm format:check` — `All matched files use Prettier code style!`
- `pnpm test` — `Test Files 31 passed (31)`; `Tests 586 passed (586)`
- `pnpm test:integration` — `Test Files 16 passed (16)`; `Tests 275 passed (275)`
- `pnpm test:coverage` — `Test Files 31 passed (31)`; `Tests 586 passed (586)`; Lines `33.97% (586/1725)`
- `pnpm build` — `✓ Compiled successfully`; `✓ Generating static pages using 11 workers (6/6)`; exit code 0
- `pnpm seed` — `Seeded 2 shops:` ร้านสวยใจ (`/suaijai`) และ Kiwi Cuts Barber (`/kiwi-cuts`)

## 4. วิธีที่ตรวจด้วยมือ และผล

เริ่ม `pnpm start -p 3100` ไม่ได้เพราะพอร์ต 3100 มี process ใช้งานอยู่ (`EADDRINUSE`) จึงใช้พอร์ต 3101 แทน โดยเริ่ม server จาก build ที่เพิ่งผ่าน จากนั้น login ด้วย cookie jar ตามวิธีใน AGENTS.md:

- Owner `/app/suaijai` → HTTP 200
- Owner `/app/suaijai/members` → HTTP 200
- Owner `/app/kiwi-cuts/members` → HTTP 404
- Staff `/app/suaijai` → HTTP 200
- Staff `/app/suaijai/members` → HTTP 403

ตรวจ server output แล้วไม่พบ render error; มี warning ว่าไม่ได้กำหนด `NEXTAUTH_URL` และ log login สำเร็จทั้งสองบัญชี ปิดเฉพาะ server ที่เริ่มบนพอร์ต 3101 หลังตรวจเสร็จ

## 5. สิ่งที่ยังไม่ได้ทำหรือไม่ได้ตรวจ

- ไม่ได้ตรวจผ่านพอร์ต 3100 เพราะมี process อื่นครอบครองอยู่; ตรวจ flow เดียวกันผ่านพอร์ต 3101 แล้ว

## 6. นอกขอบเขต / ความเสี่ยง / คำถามถึง Dev Lead

- ไม่มีการเปลี่ยนแปลงนอก brief
- ไม่มีคำถามเพิ่มเติม
