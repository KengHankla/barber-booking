# ADR-0001: ใช้ Drizzle ORM (+ SQL migration เขียนมือสำหรับ constraint)

- สถานะ: Accepted
- วันที่: 2026-11-26

## บริบท
ระบบพึ่งฟีเจอร์ PostgreSQL ที่ ORM ส่วนใหญ่ไม่ครอบคลุม: exclusion constraint บน `tstzrange` (btree_gist), Row-Level Security, `set_config` ต่อ transaction, `FOR UPDATE SKIP LOCKED`, column-level grant ต้องรัน raw SQL แน่นอน ไม่ว่าเลือก ORM ใด ตัวเลือกจึงขึ้นกับว่า ORM ขวางหรือช่วยตอนต้องใช้ฟีเจอร์เหล่านี้

## ตัวเลือก
1. **Drizzle ORM (เลือก)**
2. Prisma
3. Query builder ล้วน (Kysely) / SQL ตรงๆ (postgres.js)

## การตัดสินใจ
ใช้ Drizzle กับ driver `postgres` (postgres.js); schema TypeScript เป็น source of truth ของตาราง/คอลัมน์/index ปกติ ส่วน RLS, exclusion constraint, grant เขียนเป็นไฟล์ migration `.sql` แบบ custom (`drizzle-kit generate --custom`) และเก็บในรีโพ

## เหตุผล
- Transaction เป็น first-class และ `tx.execute(sql\`select set_config(...)\`)` ทำได้ตรงๆ จึงทำ `withTenant` ได้ง่ายและพิสูจน์ได้ว่าอยู่ใน tx เดียวกับ query ธุรกิจ
- query ใกล้ SQL อ่านแล้วเดาแผนทำงานได้ (สำคัญกับ availability และ report ที่ต้อง `AT TIME ZONE`, range operator)
- ไม่มี query engine/binary แยก ใช้กับ serverless/Docker เล็กและ CI เร็ว
- Type ของคอลัมน์ custom (`tstzrange`) ทำด้วย `customType` ได้ และไม่จำเป็นต้องให้ ORM เห็น constraint exclusion (ฐานข้อมูลบังคับเอง)

## ทางเลือกที่ไม่เลือก
- **Prisma**: DX และ ecosystem ดีกว่า คนรู้จักมากกว่า แต่ exclusion constraint/RLS ต้องอยู่นอก schema (`Unsupported`) ทำให้ schema ไฟล์ไม่ใช่ความจริงทั้งหมด และ RLS ต้องใช้ client extension + interactive transaction เพื่อ set context (ทำได้ แต่เป็นการเดินอ้อมและมีข้อจำกัดเรื่อง pooling) migration drift กับ SQL มือต้องระวัง ถ้าภายหลังต้องการเปลี่ยนไป Prisma ค่าใช้จ่ายอยู่ที่ชั้น repo/query เท่านั้น เพราะ service ไม่ผูกกับ ORM
- **Kysely/SQL ตรงๆ**: ยืดหยุ่นสุดแต่ต้องเขียน schema type/migration เอง เพิ่มงานโดยได้ประโยชน์เกินไม่มาก

## ผลที่ตามมา
- ต้องมีวินัย: การเปลี่ยน constraint/RLS ต้องเป็น migration เขียนมือเสมอ และมี guard test ตรวจว่ามี RLS ครบ
- Drizzle ยังเปลี่ยนเวอร์ชันเร็ว: pin เวอร์ชัน และจำกัดการใช้ฟีเจอร์ relational query ให้น้อย (ใช้ select/join ธรรมดา)
- ความเสี่ยง: ต้องเขียน mapping ของ error `23P01` เอง (ทำที่จุดเดียวใน `server/db/errors.ts`)
