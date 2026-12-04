# DEV-008-fix1: คืนรายการสถานะที่กัน slot ให้ตรงกับดีไซน์ และกันไม่ให้ DB กับ engine เห็นไม่ตรงกัน

- บทบาท: DEV
- Branch: `feat/m3-booking` (ห้ามสลับ ห้าม commit)
- รายงานที่: `docs/handoff/reports/DEV-008-fix1.md`
- ต่อจากงาน DEV-008 ที่ยังไม่ commit อยู่ใน working tree (อย่าย้อนงานนั้น ส่วนอื่นของ migration ผ่านการตรวจแล้ว)

## ที่มา: ความผิดพลาดอยู่ที่ใบงาน DEV-008 ของ Dev Lead ไม่ใช่ที่ Codex

ใบงาน DEV-008 ยกตัวอย่าง predicate เป็น `('pending_payment','confirmed','completed','no_show')` ซึ่งผิดจากดีไซน์เดิม Codex ทำตามใบงานและแก้ `docs/schema.md` ให้ตรง ซึ่งเป็นการตัดสินใจที่สมเหตุสมผลจากข้อมูลที่ได้ แต่ดีไซน์ที่ถูกต้องคือ:

- **สถานะที่กัน slot มีสองตัวเท่านั้น: `pending_payment` และ `confirmed`**
- `completed`, `no_show`, `cancelled`, `expired` **ไม่กัน** slot

เหตุผล (ให้เขียนลงใน `docs/schema.md` และคอมเมนต์ของ migration):
1. **เหตุผลทางธุรกิจ:** ลูกค้าไม่มาตามนัด 10:00 (`no_show`) ช่างต้องรับลูกค้า walk-in ที่มาถึง 10:10 ในช่วงเวลานั้นได้ ถ้า `no_show` ยังกัน slot ฐานข้อมูลจะปฏิเสธนัด walk-in ที่ Owner บันทึกผ่านหน้า "สร้างนัดให้ลูกค้า" (M4, D3) ซึ่งเป็นกรณีจริงของร้านตัดผม เช่นเดียวกับ `completed` ที่เสร็จก่อนเวลาแล้วช่างรับต่อ
2. **ความสอดคล้องกับ slot engine:** `occupies()` ใน `src/server/modules/availability/slots.ts` ถือว่าเฉพาะ `confirmed` และ `pending_payment` ที่ hold ยังไม่หมดอายุกินเวลา และคอมเมนต์ในไฟล์นั้นระบุว่า "same as the DB exclusion constraints" ถ้า DB กันมากกว่า engine หน้า availability จะเสนอ slot ที่ INSERT แล้วถูกปฏิเสธ
3. ข้อความใน ADR-0002 (context) พูดแค่ว่า "นัดที่ยกเลิก/หมดอายุไม่นับ" ซึ่งไม่ได้ระบุ `completed`/`no_show` ว่ากัน และ `docs/schema.md` ฉบับก่อน DEV-008 ระบุชัดว่า `completed`, `no_show` ไม่กัน slot (ห้ามแก้ ADR; ให้แก้ schema.md กลับตามนี้)

## งาน

1. `drizzle/0005_appointments.sql`: เปลี่ยน predicate เป็น `WHERE ("status" IN ('pending_payment', 'confirmed'))` และแก้คอมเมนต์เหนือ constraint ให้ตรงกับเหตุผลข้างบน (migration ยังไม่ถูก commit แก้ไฟล์เดิมได้ ไม่ต้องสร้าง 0006) ถ้า snapshot/`_journal` ได้รับผลกระทบให้ปรับ
2. `docs/schema.md`: คืนข้อความหัวข้อ "WHERE กรองสถานะ" และ SQL ให้เป็นสองสถานะ พร้อมเพิ่มประโยคเหตุผลข้อ 1 สั้นๆ (walk-in หลัง no_show)
3. `tests/integration/appointments-schema.test.ts`: ปรับ test ให้ตรงดีไซน์:
   - `pending_payment` และ `confirmed` กัน slot (ซ้อนบางส่วนได้ `23P01`)
   - `completed`, `no_show`, `cancelled`, `expired` ไม่กัน: จองนัดใหม่ซ้อนช่วงเดียวกันได้
   - เพิ่มกรณี walk-in: นัด 10:00-10:45 ถูกเปลี่ยนเป็น `no_show` แล้วเพิ่มนัด 10:10-10:55 ของช่างเดียวกันผ่าน
   - เปลี่ยนสถานะจาก `no_show` กลับเป็น `confirmed` ในขณะที่ช่วงนั้นมีนัดอื่นอยู่แล้ว ต้องได้ `23P01` (การแก้สถานะย้อนกลับต้องผ่าน constraint)
4. **test กันความไม่สอดคล้อง DB กับ engine** (สำคัญที่สุดของใบนี้): ไฟล์ใหม่ใน `tests/integration/` ที่วนทุกสถานะ (6 สถานะ; `pending_payment` ทั้งแบบ hold ยังไม่หมดอายุและแบบหมดอายุแล้ว) แล้วเทียบ "DB ปฏิเสธนัดซ้อนหรือไม่" กับ "slot engine ถือว่าช่วงนั้นถูกกินหรือไม่" (เรียก `computeSlots` จริงด้วยนัดสถานะนั้นแล้วดูว่า slot ที่ทับหายไปไหม) ผลต้องตรงกันทุกสถานะ ยกเว้นกรณี hold ที่หมดอายุแล้วที่ DB ยังกัน (เพราะ predicate อ้าง `now()` ไม่ได้ ดูหัวข้อ "Hold ที่หมดอายุ" ใน schema.md) ให้ระบุกรณีนี้เป็นข้อยกเว้นที่ตั้งใจใน test พร้อมคอมเมนต์ ไม่ซ่อน
5. ห้ามแก้ `slots.ts` และห้ามแก้ ADR

## เสร็จเมื่อ

- ชุดตรวจทั้งหมดใน AGENTS.md ผ่าน (integration สองรอบติดกัน) และ `pnpm db:reset && pnpm seed` ผ่าน
- รายงานแนบ SQL ของ constraint ใหม่ และตารางผลของ test ข้อ 4 (สถานะ / DB กัน? / engine กัน?)
