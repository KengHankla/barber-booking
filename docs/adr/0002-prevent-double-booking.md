# ADR-0002: กันจองซ้ำด้วย exclusion constraint ในฐานข้อมูล

- สถานะ: Accepted
- วันที่: 2026-11-26

## บริบท
กฎ: พนักงานคนเดียวกันห้ามมีสองนัดที่ช่วงเวลาซ้อนกัน (รวมซ้อนบางส่วน) แม้คำขอมาพร้อมกัน นัดที่ยกเลิก/หมดอายุไม่นับ นัดที่ hold รอชำระนับ (US-12, M3) ต้องใช้ได้กับทุกเส้นทางที่เขียนนัด และมี test พิสูจน์ ใช้เล่าในสัมภาษณ์ได้

## ตัวเลือก
1. **Exclusion constraint `EXCLUDE USING gist (staff_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status IN (...))` (เลือก)**
2. SELECT ตรวจแล้ว INSERT ในแอป
3. `SELECT ... FOR UPDATE` แถว staff (หรือ advisory lock ต่อ staff) แล้วตรวจ-INSERT
4. ระดับ isolation `SERIALIZABLE` + retry
5. `UNIQUE (staff_id, starts_at)` บน slot grid / ตาราง slot ที่สร้างล่วงหน้า
6. Distributed lock (Redis)

## การตัดสินใจ
ใช้ exclusion constraint เป็นกลไกหลัก แอปไม่ทำ lock ใดๆ เพียงจับ `SQLSTATE 23P01` แปลเป็น `SLOT_TAKEN` (รายละเอียด: schema.md หัวข้อ 4)

## เหตุผล
- ถูกต้องโดยโครงสร้าง: invariant อยู่ที่ที่เดียวกับข้อมูล ทุกเส้นทางเขียน (ออนไลน์, owner, job ชุบนัด, SQL มือ) ได้รับการป้องกันเท่ากัน
- ไม่มี lock ที่ต้องจำลำดับ ไม่มี retry loop ซับซ้อน ผู้แพ้ได้ error ทันทีหลังผู้ชนะ commit
- ครอบคลุมนัดซ้อนบางส่วนโดยธรรมชาติ ต่างจาก unique
- ทดสอบง่าย: test ระดับ SQL ตรงๆ + concurrency test ด้วย connection จริง

## ทางเลือกที่ไม่เลือก
- **ตรวจในแอป**: race condition ตรงๆ ภายใต้ READ COMMITTED
- **FOR UPDATE / advisory lock**: ถูกต้องถ้าทุกเส้นทางจำได้ว่าต้อง lock แต่ถ้า dev ลืมเส้นทางเดียวก็พัง และ lock แถว staff ทำให้จองคนเดียวกันต่อคิวทั้งหมดแม้ต่างวัน; ใช้ได้เป็น fallback ถ้าต้องย้ายไปฐานข้อมูลที่ไม่มี exclusion
- **SERIALIZABLE**: ได้ผลถูกต้อง แต่ต้อง retry ทุกจุดและ predicate lock กว้างกว่า ทำให้ conflict เกินจำเป็น
- **UNIQUE บน slot / ตาราง slot**: ใช้ได้ต่อเมื่อทุกนัดอยู่บน grid และความยาวเท่ากัน แต่บริการยาวต่างกันและร้านเปลี่ยน step ได้; ตาราง slot ล่วงหน้าต้องสร้าง/ล้างตลอดและยังต้องจัดการหลาย slot ต่อนัด
- **Redis lock**: เพิ่ม infra และเป็น lock ที่ไม่ผูกกับ commit ของข้อมูล (lock หมดอายุก่อน commit ได้)

## ผลที่ตามมา
- ผูกกับ PostgreSQL (ยอมรับ ADR-0001/0003 ผูกอยู่แล้ว) และต้องมี `btree_gist` (มีใน Postgres ที่ managed ทั่วไป เช่น Neon, Supabase, RDS)
- hold ที่หมดอายุยังกัน slot จนกว่าจะถูก sweep เพราะ predicate อ้าง `now()` ไม่ได้ → ใช้ lazy sweep ตอนจอง + job (ADR-0007)
- ข้อความ error จากฐานข้อมูลต้องไม่หลุดถึงผู้ใช้ ต้องแปลที่จุดเดียว
- ไม่มี buffer ระหว่างนัด (เพิ่มได้โดยขยายช่วงเวลาที่ตรวจ)
