# DEV-004-fix2: query key ซ้ำ และ log error ของ availability route

- บทบาท: DEV
- Branch: `feat/m2-availability` (ห้ามสลับ ห้าม commit)
- รายงานที่: `docs/handoff/reports/DEV-004-fix2.md`
- อ่านก่อน: `AGENTS.md`, `docs/handoff/reports/QA-001.md` (ข้อ 6)

## คำตัดสินของ Dev Lead ต่อบั๊กใน QA-001

QA รายงานว่า query field เกิน และ key ซ้ำ ไม่ได้ 400 Dev Lead แยกเป็นสองกรณี:

1. **field ที่ไม่รู้จัก** (เช่น `&utm_source=x`, `&fbclid=...`): **ไม่ใช่บั๊ก** ให้ละไว้และตอบ 200 ตามเดิม เพราะลิงก์ที่แชร์มักติดพารามิเตอร์ติดตามมาด้วย
2. **key ที่รู้จักแต่ส่งซ้ำ** (`serviceId`, `staffId`, `date` มากกว่าหนึ่งค่า): **เป็นบั๊ก** ต้องได้ 400 `VALIDATION` พร้อมข้อความไทยที่ field นั้น (เพิ่มใน `src/i18n/th.ts`) แทนการใช้ค่าตัวท้ายเงียบๆ

## งาน

1. `src/app/api/public/[slug]/availability/route.ts`: ตรวจ key ซ้ำก่อน parse (เช่น ใช้ `searchParams.getAll(key).length > 1`) สำหรับ field ที่ schema รู้จัก
2. ใน catch ของ route: error ที่ไม่ใช่ `AppError` (จะตอบ 500) ต้อง log ด้วย logger ของโปรเจกต์ (pino ดู `src/lib/` หรือ route อื่นที่ log อยู่แล้ว) พร้อม slug และ route แต่ **ห้าม log query ทั้งก้อนหรือ IP** และ response ยังเป็น error body ทั่วไปเหมือนเดิม
3. `tests/integration/availability-route.test.ts`: แยก test `it.fails` เดิมเป็นสอง test ปกติ:
   - field ที่ไม่รู้จัก → 200 และผลเหมือนไม่ส่ง field นั้น
   - key ซ้ำของ `serviceId`, `staffId`, `date` → 400 ข้อความไทย
4. unit test ของ logic ตรวจ key ซ้ำ (ถ้าแยกเป็นฟังก์ชัน)

## เสร็จเมื่อ

- ชุดตรวจทั้งหมดใน AGENTS.md ผ่าน และรัน `pnpm seed` แล้ว ไม่มี `it.fails` เหลือในไฟล์นี้
- curl บน `pnpm start -p 3101`: key ซ้ำ = 400, มี `utm_source` = ไม่ใช่ 400
