# DEV-004-fix1: เขียน integration test ที่ค้าง และแก้จุดที่ Claude เจอ

- บทบาท: DEV
- Branch: `feat/m2-availability` (ห้ามสลับ ห้าม commit)
- รายงานที่: `docs/handoff/reports/DEV-004-fix1.md`
- ต่อจากงาน DEV-004 ที่ยังไม่ commit อยู่ใน working tree (อย่าย้อนงานนั้น)

## ที่มา

รอบ DEV-004 PostgreSQL ไม่ได้รัน (Docker ปิดอยู่) ตอนนี้ Claude เปิดแล้วและยืนยันว่า `localhost:5432` ใช้งานได้ (integration test รันได้ 274/275 ข้อ) ไม่ต้องใช้คำสั่ง `docker` ถ้า `pnpm test:integration` ต่อ DB ไม่ได้ (`ECONNREFUSED`) ให้หยุดและรายงาน ห้ามข้ามขั้น integration

## งาน

1. **test isolation matrix ล้ม** (`tests/integration/isolation/actions-matrix.test.ts` > "each Route Handler is listed"): เพิ่ม `GET /api/public/[slug]/availability` ลงใน matrix ตามรูปแบบเดิม (เป็น route สาธารณะ แต่ต้องพิสูจน์ว่าไม่รั่วข้ามร้าน)
2. **ข้อความ error ภาษาอังกฤษ:** query `serviceId=bad` ได้ field error `"Invalid UUID"` ให้เป็นข้อความไทยจาก `src/i18n/th.ts` เหมือน field อื่น (ตรวจ `staffId` ด้วย)
3. **integration test ที่ brief DEV-004 กำหนดแต่ยังไม่ได้เขียน** (Postgres จริง, `now` คงที่):
   - slug ไม่มี = 404
   - ร้าน A ขอ serviceId หรือ staffId ของร้าน B = 404 และ body ไม่มีข้อมูลร้าน B
   - ช่างที่ปิด หรือไม่ได้ผูกบริการนั้น ไม่ปรากฏใน "ใครก็ได้" และขอตรงๆ ได้ 404
   - "ใครก็ได้" ไม่มี `staffId` ใน response
   - วันหยุดทั้งร้าน = `slots: []` และ `nextAvailableDate` ถูกวัน
   - `tenantTimezone` ตรงกับร้าน และ slot ของร้าน Auckland ถูกต้องตามโซน (เช่น เปิด 09:00 เวลา Auckland = เวลา UTC ที่ถูกต้องในวันนั้น)
   - query ผิด = 400; เกิน rate limit = 429 + `Retry-After`
   - เรียก route handler ผ่าน HTTP จริง (`pnpm start`) หรือเรียกฟังก์ชัน `GET` ของ route โดยตรงตามที่ test เดิมในโปรเจกต์ทำ ให้ดูแบบเดิมก่อน

## เสร็จเมื่อ

- ชุดตรวจทั้งหมดใน AGENTS.md ผ่าน **รวม `pnpm test:integration` และ `pnpm seed`** (ถ้าผ่านไม่ได้ ห้ามรายงานว่าเสร็จ)
- curl บน `pnpm start -p 3101`: slug ไม่มี = 404, query ผิด = 400 ข้อความไทย
