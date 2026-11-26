# ADR-0006: Auth.js (Credentials + JWT) และ signed link แบบ HMAC สำหรับลูกค้า/คำเชิญ

- สถานะ: Accepted
- วันที่: 2026-11-26

## บริบท
Owner/Staff ต้อง login ด้วยอีเมล+รหัสผ่าน (US-02) ลูกค้าไม่มีบัญชี แต่ต้องดู/ยกเลิกนัดผ่านลิงก์ในอีเมลที่เดายาก (US-13) และคำเชิญพนักงานเป็นลิงก์ใช้ครั้งเดียวหมดอายุได้ (US-03) stack ที่วางไว้คือ Auth.js

## การตัดสินใจ
**Staff/Owner**
- Auth.js Credentials provider, session strategy `jwt` (Credentials ไม่รองรับ database session) JWT เก็บเฉพาะ `userId`
- Role/membership โหลดจาก DB ทุก request ผ่าน `tenantAction` เพื่อให้การเพิกถอนสิทธิ์มีผลทันที
- Password: argon2id (`@node-rs/argon2`); login คืนข้อความเดียวกันทั้งอีเมลไม่มี/รหัสผิด; rate limit ต่อ IP+อีเมล (ตาราง `rate_limits`)

**ลิงก์ลูกค้า/คำเชิญ**
- รูปแบบ `{id}.{signature}` โดย `signature = base64url(HMAC-SHA256(LINK_SECRET, kind || id || version))`, `id` เป็น uuid สุ่ม, `version` คือ `appointments.link_version` (หรือสถานะ/วันหมดอายุของ `invitations`)
- ตรวจด้วย `timingSafeEqual`; สถานะใช้แล้ว/หมดอายุ/เพิกถอนตรวจจาก DB
- ไม่เก็บ token ใน DB; เพิกถอนรายนัดโดยเพิ่ม `link_version`; เพิกถอนทั้งระบบโดยหมุน `LINK_SECRET`

## เหตุผล
- Job ที่ส่งอีเมลทีหลังต้องสร้างลิงก์ได้ ถ้าเก็บเฉพาะ hash ของ token สุ่มก็ใส่ลงอีเมลไม่ได้ และถ้าเก็บ token ดิบใน payload ของ outbox จะมี secret ค้างในตาราง HMAC ให้ลิงก์ที่คำนวณซ้ำได้โดยไม่ต้องเก็บ secret ต่อรายการ
- uuid v4 + HMAC ทำให้เดาไม่ได้ ไม่เปิดเผย ID ลำดับ (non-functional ของ mvp-scope)
- JWT stateless ใช้กับ Credentials ได้ตรงตามข้อจำกัดของ Auth.js และไม่ต้องมีตาราง session

## ทางเลือกที่ไม่เลือก
- **Token สุ่มเก็บ hash ใน DB**: ปลอดภัยดีและเพิกถอนง่าย แต่ต้องส่ง token ดิบให้ job ส่งเมล (ต้องเก็บดิบชั่วคราว) ซับซ้อนกว่าที่ได้
- **Database sessions / Lucia / better-auth**: ควบคุมได้มากกว่า แต่ stack ที่ตกลงไว้คือ Auth.js และ JWT เพียงพอ เนื่องจาก authorization ตรวจจาก DB อยู่แล้ว
- **Magic link / OAuth**: เพิ่มงาน/พึ่งภายนอก ไม่จำเป็นต่อ MVP
- **บัญชีลูกค้า**: ตัดไป (L-07)

## ผลที่ตามมา
- JWT เพิกถอนทันทีไม่ได้ (ยกเว้นเปลี่ยน secret) แต่เนื่องจากมีแค่ `userId` และ authorization ตรวจ DB จึงเสี่ยงต่ำ; ผู้ใช้ที่ถูกลบจะไม่มี membership จึงเข้าไม่ได้
- ผู้ครอบครองลิงก์ = เข้าถึงนัดนั้นได้ จึงให้ลิงก์เห็นเฉพาะนัดนั้นและมีกฎเส้นตายยกเลิก; ลิงก์ในอีเมลจึงถือเป็น secret (หน้าตั้ง `Referrer-Policy: no-referrer`, `noindex`)
- ไม่มี forgot password/verify email ของ Owner ใน MVP: เจ้าของย้ายไป Later แล้ว (decisions.md รอบที่ 2) เมื่อทำจริงให้ใช้ token สุ่มเก็บ hash ใน DB ใช้ครั้งเดียว หมดอายุสั้น (ต่างจากลิงก์ลูกค้าเพราะไม่ต้องสร้างซ้ำจาก job) และต้องเพิกถอน session เดิมได้ (เช่น `users.session_version` ใน JWT)
- `LINK_SECRET` ต้องอยู่ใน env และไม่ commit
