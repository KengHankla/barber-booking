# ADR-0007: Hold slot ด้วยนัดสถานะ pending_payment และประมวลผลชำระแบบ idempotent

- สถานะ: Accepted (ชำระหลังหมดเวลา hold: ตัดสินใจแล้วใน decisions.md รอบที่ 2; นโยบายคืนมัดจำเมื่อลูกค้ายกเลิกและปุ่ม "บันทึกว่าคืนเงินแล้ว" ของ Owner: ตัดสินใจแล้วในรอบที่ 3; กรณีขอบมัดจำเข้าหลังยกเลิก/หลังเวลาเริ่ม, ร้านยกเลิก และนัดที่ร้านสร้างไม่มีมัดจำ: ตัดสินใจแล้วในรอบที่ 4)
- วันที่: 2026-11-26 (ปรับหลัง decisions.md รอบที่ 2-5)

## บริบท
บริการที่มีมัดจำต้องกัน slot ชั่วคราวระหว่างลูกค้าชำระ และยืนยันนัดเมื่อชำระสำเร็จ ผลชำระจาก provider อาจซ้ำ ล่าช้า หรือไม่มา (US-16, M5) ไม่เรียกเก็บเงินจริง (test mode)

## ตัวเลือก
1. **Hold = แถว appointment สถานะ `pending_payment` + `hold_expires_at`; อยู่ภายใต้ exclusion constraint เดียวกับนัดจริง (เลือก)**
2. ตาราง `slot_holds` แยก
3. Hold ใน Redis/แคชพร้อม TTL
4. ไม่ hold: จองหลังชำระสำเร็จเท่านั้น

## การตัดสินใจ
- สร้าง appointment `pending_payment` + `payments(pending)` ใน tx เดียว; `hold_expires_at = now + policy.holdMinutes` (ค่ากลางทั้งระบบจาก app config, architecture.md หัวข้อ 10.1)
- ชำระสำเร็จ → `confirmed`; หมดเวลา → `expired` โดย `tick()` (และ lazy sweep ตอนจอง, ดู ADR-0002)
- Webhook: `INSERT INTO payment_events ... ON CONFLICT (provider, event_id) DO NOTHING`; ถ้าไม่ได้แถวใหม่ = เหตุการณ์ซ้ำ → ตอบ 200 เฉยๆ; ถ้าได้ แถวใหม่ → ประมวลผลใน tx เดียวกัน; การเปลี่ยนสถานะเป็น conditional UPDATE (`WHERE status = 'pending'`) เพื่อให้ปลอดภัยแม้ event ต่างชนิด/สลับลำดับ
- **ชำระสำเร็จแต่นัดเป็น `expired` (ตัดสินใจแล้ว, decisions.md รอบที่ 2)**: ใน tx เดียวกับการประมวลผล event ใช้ SAVEPOINT แล้วพยายาม `UPDATE ... SET status='confirmed' WHERE id=$1 AND status='expired'` (constraint ตัดสินว่า slot ยังว่างหรือไม่ ไม่ตรวจเองในแอป)
  - สำเร็จ → นัด `confirmed` + `payments.succeeded` + status_event (`actor_type='system'`) + enqueue ยืนยัน/reminder (ถ้ายังไม่เลยเวลา) ใน tx เดียว
  - ได้ `23P01` (slot ถูกจองไปแล้ว) → rollback ถึง SAVEPOINT, นัดคง `expired`, `payments.status = 'refund_required'` และ enqueue เมลแจ้งลูกค้า (จะได้รับเงินคืนจากร้าน) และแจ้ง Owner; Owner คืนเงินเองแล้วตั้ง `refunded` (refund อัตโนมัติอยู่ใน Later L-03)
  - ทุกกรณีที่ตั้ง `refund_required` จาก webhook ใช้ `refund_reason = 'late_payment'`
  - นัดที่ถูก `cancelled` ไปแล้ว → ไม่ชุบ ตั้ง `refund_required` แบบเดียวกัน (ตัดสินใจแล้ว decisions.md รอบที่ 4)
  - นัดเลยเวลาเริ่มไปแล้วตอน webhook มา (`now >= starts_at` ตาม `Clock`) → ไม่ชุบ ตั้ง `refund_required` (ตัดสินใจแล้ว decisions.md รอบที่ 4)
- **คืนมัดจำเมื่อยกเลิกนัด (ตัดสินใจแล้ว, decisions.md รอบที่ 3)**: กฎอยู่จุดเดียวใน `payments/policy.ts` เป็น pure function `refundOnCancel({ actor, startsAt, now, policy }) → 'full' | 'none'`
  - เส้นตาย = `starts_at - policy.cancelDeadlineHours` ประเมินด้วย `Clock` ตอนยกเลิกและค่า policy ปัจจุบัน (architecture.md หัวข้อ 10.1)
  - ลูกค้ายกเลิก `now <= เส้นตาย` (ตรงเส้นตายพอดีนับเป็นก่อนเส้นตาย, decisions.md รอบที่ 5) → `full`: ใน tx เดียวกับการยกเลิกนัด `UPDATE payments SET status='refund_required', refund_reason='customer_cancelled', refund_required_at=now() WHERE appointment_id=$1 AND status='succeeded'` + เมลยกเลิกถึงลูกค้าบอกว่าร้านจะคืนมัดจำ + แจ้ง Owner ว่ามีมัดจำต้องคืน
  - ลูกค้ายกเลิก `now > เส้นตาย` → `none`: payment คง `succeeded` (มัดจำถูกริบ) ไม่ต้องมีคอลัมน์เพิ่ม เพราะ "นัด cancelled + payment succeeded" คือหลักฐานในตัว และ status_event ของการยกเลิกบันทึกเวลา/ผู้ทำไว้แล้ว; หน้า `b/{token}` แสดงคำเตือน "ไม่คืนมัดจำ" ก่อนกดยืนยัน และเมลยกเลิกระบุว่าไม่คืน
  - ร้านเป็นฝ่ายยกเลิก (Owner/Staff) → `full` เสมอไม่ว่าเวลาใด `refund_reason='shop_cancelled'` (ตัดสินใจแล้ว decisions.md รอบที่ 4)
  - นัด `pending_payment` ที่ถูกยกเลิกก่อนชำระ → ไม่มีเงินให้คืน payment คง `pending`; ถ้าเงินเข้ามาภายหลัง → `refund_required` (`late_payment`) ตามข้อชำระหลังยกเลิกข้างบน
  - ยกเลิกซ้ำ: conditional UPDATE ของนัดไม่ได้แถว → ไม่แตะ payment (idempotent)
- **Owner บันทึกว่าคืนเงินแล้ว (ตัดสินใจแล้ว, decisions.md รอบที่ 3, อยู่ใน MVP)**: action `markDepositRefunded(paymentId)` permission เฉพาะ Owner
  - `UPDATE payments SET status='refunded', refunded_at=now(), refunded_by=ctx.userId WHERE id=$1 AND status='refund_required' RETURNING *`
  - ไม่ได้แถว → อ่านแถวอีกครั้ง: เป็น `refunded` อยู่แล้ว → ตอบสำเร็จโดยไม่เปลี่ยน `refunded_at/refunded_by` เดิม (idempotent, กดซ้ำหรือสองแท็บพร้อมกันได้ผลเดียว); สถานะอื่น → 409 `INVALID_STATE`; ไม่พบ (รวมของร้านอื่นที่ RLS ซ่อน) → 404
  - ไม่ส่งเมลถึงลูกค้าใน MVP (ร้านแจ้งเองตอนโอนคืน) ไม่ทำ refund ผ่าน provider (Later L-03)
- **State machine ของ payment** (บังคับในแอปด้วย conditional UPDATE ทุก transition; schema.md หัวข้อ payments):
  ```
  pending         -> succeeded | failed | refund_required (late_payment)
  succeeded       -> refund_required (customer_cancelled ก่อนเส้นตาย | shop_cancelled)
  refund_required -> refunded (Owner เท่านั้น)
  failed, refunded = สถานะปลายทาง
  ```
- ลำดับ lock เมื่อแตะทั้งนัดและ payment ใน tx เดียว (ยกเลิก, webhook): UPDATE แถว appointment ก่อนแล้วจึง payment เสมอ เพื่อไม่ให้ยกเลิกกับ webhook ที่มาพร้อมกัน deadlock
- ผู้ให้บริการอยู่หลัง interface `PaymentProvider` (`createCheckout`, `verifyWebhook`); implementation หลัก `fake` (หน้า checkout จำลอง + webhook ที่ sign เอง) และ `stripe` (test mode) เป็น adapter เสริม
- บริการที่ `deposit_minor = 0` ข้ามขั้นตอน → `confirmed` ทันที
- นัดที่ร้านสร้าง (`source='manual'`, walk-in/โทร) ไม่เก็บมัดจำแม้บริการมี `deposit_minor > 0` → `confirmed` ทันที ไม่มีแถว `payments` (decisions.md รอบที่ 4; DB กันด้วย check ใน schema.md) ดังนั้นร้านยกเลิกนัดเหล่านี้ไม่มี payment ให้แตะ

## เหตุผล
- ใช้ constraint เดิมครอบทั้ง hold และการชุบนัด ไม่ต้องมีตรรกะกันชนที่สอง
- Hold และนัดอยู่แถวเดียว การยืนยัน = เปลี่ยนสถานะ ไม่มี race ระหว่าง "ลบ hold / สร้างนัด"
- Idempotency ผูกกับ unique constraint ที่ฐานข้อมูล ไม่ใช่ตรวจในหน่วยความจำ
- `fake` provider ทำให้ผู้ที่ clone รันครบ flow โดยไม่ต้องมีบัญชี และทดสอบกรณีซ้ำ/ล่าช้า/ไม่มาได้ตรงๆ (M5 DoD)

## ทางเลือกที่ไม่เลือก
- **ตาราง `slot_holds` แยก**: ต้องมี exclusion constraint ข้ามสองตารางไม่ได้ (ต้องรวมช่วงสองตาราง) จึงกลับไปพึ่ง lock/การตรวจในแอป
- **Redis TTL**: ไม่ atomic กับ DB, เพิ่ม infra
- **ไม่ hold**: ลูกค้าอาจจ่ายเงินแล้วพบว่า slot ถูกจองไปแล้ว UX แย่และสร้าง refund บ่อย

## ผลที่ตามมา
- ช่วงที่ hold หมดอายุแต่ยังไม่ถูก sweep slot ยังถูกกันอยู่ → lazy sweep ตอนจอง และ availability ถือว่าว่าง
- รายงานและ dashboard ต้องกรอง `pending_payment/expired` ออกจากนัดที่ "นับ" (กำหนดในรายงาน: นับ confirmed/completed/no_show/cancelled; รายได้มัดจำนับจาก `payments.succeeded`)
- คืนเงินจริงทำนอกระบบโดย Owner; ระบบตั้ง `refund_required` อัตโนมัติตามกฎข้างบน (Owner ไม่ต้องตั้งเอง) และ Owner ปิดเป็น `refunded` ด้วยปุ่มเดียว ไม่ทำ refund ผ่าน provider (Later L-03)
- รายงานรายได้มัดจำนับเฉพาะ `payments.status = 'succeeded'` จึงรวมมัดจำที่ถูกริบ (ยกเลิกหลังเส้นตาย) และไม่รวม `refund_required`/`refunded`; Owner ต้องเห็นรายการ `refund_required` ค้างได้ในหน้านัด (ตัวกรอง "ต้องคืนมัดจำ")
