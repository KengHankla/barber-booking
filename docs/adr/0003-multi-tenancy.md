# ADR-0003: Multi-tenancy แบบ shared schema + tenant_id + RLS

- สถานะ: Accepted
- วันที่: 2026-11-26

## บริบท
หลายร้านใช้ระบบเดียว ข้อมูลร้านหนึ่งต้องไม่รั่วไปอีกร้าน (US-04, M1) ผู้พัฒนาคนเดียว ไม่มีทีมความปลอดภัย จึงต้องการกลไกที่ "ลืมแล้วไม่พัง" และตรวจอัตโนมัติได้ ร้านเป็นร้านเล็ก จำนวน tenant มาก ข้อมูลต่อ tenant น้อย

## ตัวเลือก
1. **Shared DB, shared schema, `tenant_id` ทุกตาราง + PostgreSQL RLS + composite FK (เลือก)**
2. Shared schema + `tenant_id` เฉพาะ filter ในแอป (ไม่มี RLS)
3. Schema ต่อ tenant
4. Database ต่อ tenant

## การตัดสินใจ
ใช้ตัวเลือก 1: ทุกตารางข้อมูลร้านมี `tenant_id`; แอปเชื่อมต่อด้วย role `app_rw` (ไม่ใช่ owner/ไม่มี BYPASSRLS); ทุกการเข้าถึงผ่าน `withTenant(ctx, fn)` ที่เปิด tx และ `set_config('app.tenant_id', id, true)`; FK ข้ามตารางเป็น composite `(tenant_id, id)`; งานข้ามร้านใช้ system client ที่จำกัดตาม allowlist (รายละเอียด architecture.md หัวข้อ 5)

## เหตุผล
- Fail closed: ลืม `WHERE tenant_id` ได้ 0 แถว ไม่ใช่ข้อมูลรั่ว; ลืมตั้ง context ก็ได้ 0 แถว
- ตรวจอัตโนมัติได้: guard test บังคับว่าตารางที่มี `tenant_id` ทุกตารางเปิด RLS
- ถูกที่สุดและง่ายสุดสำหรับ migration (ครั้งเดียวทุก tenant), connection pool เดียว, รองรับ tenant จำนวนมาก
- เป็นรูปแบบที่ผู้สัมภาษณ์คุ้นเคยและอธิบาย trade-off ได้

## ทางเลือกที่ไม่เลือก
- **filter ในแอปอย่างเดียว**: ง่ายที่สุดแต่พึ่งความจำของ dev ทุก query; แค่ query เดียวพลาดคือข้อมูลรั่ว
- **Schema ต่อ tenant**: แยกชัดกว่า แต่ migration ต้องรันทุก schema, `search_path` จัดการกับ pool ยุ่ง, ไม่คุ้มสำหรับร้านเล็กจำนวนมาก
- **Database ต่อ tenant**: แยกสูงสุดและเหมาะ enterprise/compliance แต่ต้นทุนและงาน ops สูงเกินกว่าเป้าหมายและงบ portfolio

## ผลที่ตามมา
- ทุก query ธุรกิจต้องอยู่ใน transaction (overhead เล็กน้อย; เปลี่ยน connection mode ต้องคง transaction pooling ได้ เพราะใช้ `set_config(..., true)`)
- ต้องมี system client สำหรับ login/webhook/worker ซึ่งเป็นจุดเสี่ยงที่ต้องคุมด้วย allowlist และ review
- test ต้องรันด้วย role `app_rw` ไม่ใช่ superuser มิฉะนั้นไม่ได้ทดสอบ RLS จริง (CI ตั้งค่าให้)
- เพิ่มต้นทุนเล็กน้อยต่อ query จาก policy; ยอมรับได้ที่ขนาดนี้ (index นำด้วย `tenant_id` หรือมี filter เฉพาะอยู่แล้ว)
- ถ้าอนาคตมีลูกค้า enterprise: ย้ายบาง tenant ไป DB แยกได้เพราะ `withTenant` เป็นจุดเดียวที่เลือก connection
