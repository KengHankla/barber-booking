# DEV-009-fix1: deadlock และ error ผิดประเภทเมื่อจองพร้อมกัน (บั๊กจริงที่ QA-003 เจอ) + ซ่อม harness

- บทบาท: DEV (ส่วน A) แล้วเป็น QA (ส่วน B: แก้ได้เฉพาะไฟล์ test/helper และ config ของ test)
- Branch: `feat/m3-booking` (ห้ามสลับ ห้าม commit)
- รายงานที่: `docs/handoff/reports/DEV-009-fix1.md`
- ต่อจาก harness ของ QA-003 ที่ยังไม่ commit (`tests/helpers/parallel.ts`, `tests/integration/concurrency/booking.test.ts`) อย่าย้อนงานนั้น
- อ่านก่อน: `AGENTS.md`, `docs/handoff/tasks/QA-003.md`, `docs/adr/0002-prevent-double-booking.md`, `src/server/modules/appointments/book.ts`, `src/server/db/errors.ts`

## สิ่งที่ Claude ตรวจพบเอง (QA-003 ของ Codex จบไม่ได้เพราะโควตาหมด ไม่มีรายงาน)

### บั๊กของ harness (ทำให้ test ไม่ได้ทดสอบอะไรเลย)

`clearAppointments()` ลบ `appointments` ก่อน `appointment_status_events` ที่อ้างถึง จึงชน FK (`23503`) ตั้งแต่ round แรก test ตายใน 0.3 วินาที และ `it.fails` ซ่อนไว้ว่าเป็น "บั๊กที่รู้แล้ว" ทั้งที่ scenario ไม่ได้รันเลย

### บั๊กจริงของ `bookAppointment` (หลังซ่อมการลบแล้วรัน 2-5 รอบ/scenario)

ไม่พบนัดซ้อนในฐานข้อมูลเลย (constraint ทำงาน) แต่ error ที่ผู้ใช้ได้ผิด และ "ใครก็ได้" จองได้น้อยกว่าที่ควร:

1. **`40P01 deadlock detected` หลุดออกมาเป็น error ดิบ** ในทุก scenario ที่มีการซ้อน (นับได้ 32 ครั้งใน 2 รอบ) สาเหตุ: เมื่อสองทรานแซกชัน INSERT แถวที่ขัดกันพร้อมกัน ทั้งคู่ใส่ index entry ก่อนแล้วต่างรอกันเอง PostgreSQL จึงยกเลิกฝ่ายหนึ่งด้วย deadlock นี่เป็นพฤติกรรมปกติของ exclusion constraint ไม่ใช่บั๊กของ PostgreSQL แต่ `bookAppointment` จับเฉพาะ `23P01` ผลคือ:
   - ลูกค้าได้ error 500 แทน "ช่วงเวลานี้ถูกจองแล้ว"
   - "ใครก็ได้" 4 ช่าง: จองสำเร็จแค่ 2 (ควรได้ 4) เพราะคำขอที่โดน deadlock ไม่ไปลองช่างคนถัดไป
   - ช้า: แต่ละ deadlock รอ `deadlock_timeout` (ค่าเริ่ม 1 วินาที) รอบละ ~3.4 วินาที ทั้งไฟล์ 50 รอบใช้ ~20 นาที
2. **`CONFLICT` แทน `SLOT_TAKEN`**: เมื่อ pre-check (`isSlotBookable` พร้อม `occupied` ที่โหลดใน tx) เห็นว่านัดของคนอื่น commit ไปแล้ว โค้ดโยน `bookingErrors.unavailable()` (`CONFLICT`) ทำให้ UI แสดงข้อความผิดและไม่เสนอเวลาใหม่

## ส่วน A: แก้ `bookAppointment` (DEV)

1. **แยกเหตุผลของ pre-check:** ตรวจกฎเวลา (อดีต, min notice, max advance, นอกเวลาทำการ, ทับพัก, วันหยุด) โดย **ไม่นับ** `occupied` ก่อน ถ้าผิดกฎ = `VALIDATION` (422) พร้อม field `startsAt` และข้อความไทยที่บอกเหตุผล; ถ้าผ่านกฎแต่ช่วงนั้นถูกนัดอื่นกินแล้ว (ตาม `occupied`) = `SLOT_TAKEN` (409) สำหรับ "ใครก็ได้" ให้ตัดเฉพาะช่างที่ถูกกินออก ถ้าไม่เหลือใคร = `SLOT_TAKEN` ลบ `bookingErrors.unavailable()` ถ้าไม่มีใครใช้แล้ว
2. **จัดการ `40P01` ที่ INSERT ใน savepoint:** เพิ่ม `DEADLOCK_DETECTED: '40P01'` ใน `PG_ERROR` แล้วใน loop ของ candidate:
   - deadlock ที่ INSERT = แพ้การแข่งขันกับคำขออื่นที่ช่วงเวลาทับกัน: rollback ถึง savepoint แล้ว **ลองช่างคนเดิมซ้ำ** (สูงสุด 3 ครั้ง) เพราะรอบใหม่จะรอฝ่ายที่ชนะ commit แล้วได้ผลชัด (สำเร็จหรือ `23P01`)
   - ครบจำนวนแล้วยัง deadlock: ถือเป็น `SLOT_TAKEN` สำหรับช่างคนนั้น (ช่างเฉพาะคน = จบด้วย `SLOT_TAKEN`; "ใครก็ได้" = ไปคนถัดไป)
   - error อื่นที่ไม่รู้จักยังต้องโยนต่อ (ห้ามกลืน)
   - **ห้ามเพิ่ม lock ระดับแอป** (ADR-0002) และห้ามเปลี่ยน isolation level
3. `mapDatabaseError` ยังแปลเฉพาะ `23P01` เป็น `SLOT_TAKEN` ที่ขอบเดียว; deadlock ที่เหลือหลัง retry ให้แปลใน `book.ts` (มีเหตุผลทางธุรกิจ) พร้อมคอมเมนต์
4. เพิ่มคำอธิบายสั้นใน `docs/schema.md` หัวข้อ 4 ว่า INSERT ที่ขัดกันพร้อมกันอาจได้ deadlock แทน `23P01` และแอป retry ช่างเดิมแบบจำกัดครั้ง (ห้ามแก้ ADR-0002; DEV-013 จะเล่าในเอกสาร)
5. unit/integration test ใหม่ใน `book.test.ts`: pre-check ที่เห็นนัดที่ commit แล้วได้ `SLOT_TAKEN`; ผิดกฎเวลาได้ `VALIDATION` field `startsAt`

## ส่วน B: ซ่อม harness ของ QA-003 (QA)

1. `clearAppointments()` ลบ `appointment_status_events` ของ tenant ก่อน แล้วค่อยลบ `appointments` (system client)
2. เอา `it.fails` ออก และแยกเป็น **หนึ่ง `it` ต่อ scenario** (7 ตัว) เพื่อให้รู้ว่า scenario ไหนล้ม; issue ของแต่ละ scenario ต้องพิมพ์ seed ออกมาเมื่อล้ม และ assertion แรกต้องเป็นรายการ issue (ไม่ใช่จำนวนรอบ) เพื่อไม่ให้ข้อมูลสำคัญถูกบัง
3. ทุก failure ที่ไม่ใช่ `SLOT_TAKEN` ต้องบันทึก SQLSTATE/ข้อความของ error จริง (ไม่ใช่แค่ `UNKNOWN`)
4. ความเร็ว: ตั้ง `deadlock_timeout` ของ PostgreSQL ในสภาพแวดล้อม dev/test ให้ต่ำ (เช่น `100ms` ผ่าน `command` ใน `docker-compose.yml` เช่น `postgres -c deadlock_timeout=100ms`) และระบุใน README หัวข้อ Setup ว่าต้อง `docker compose up -d` ใหม่หนึ่งครั้ง; ปรับจำนวนรอบให้ทั้งไฟล์จบภายใน ~2 นาทีโดยไม่ต่ำกว่า 20 รอบต่อ scenario (ระบุเหตุผลในรายงาน) **แต่ห้ามลดจำนวนคำขอพร้อมกันต่อรอบ** (20-50 ตามใบเดิม) เพราะความพร้อมกันคือสิ่งที่ทดสอบ
5. timeout ของแต่ละ `it` ให้พอกับเวลาจริง (ระบุค่าและเหตุผล)

## เสร็จเมื่อ

- ชุดตรวจทั้งหมดใน AGENTS.md ผ่าน และ `pnpm test:e2e` ผ่าน
- รัน `pnpm test:integration` **20 ครั้งติดกัน** ผ่านทั้ง 20 ครั้ง (ไม่ซ้อนกัน) ใส่เวลาและผลแต่ละครั้งในรายงาน และไม่มี `it.fails`/`it.skip` ในไฟล์ concurrency
- รายงานมีตาราง scenario / จำนวนรอบ / คำขอต่อรอบ / ผลที่ตรวจ / เวลา และจำนวน deadlock ที่ถูก retry (log ระดับ debug หรือ counter ใน test)
- รัน `pnpm seed` คืนข้อมูล
