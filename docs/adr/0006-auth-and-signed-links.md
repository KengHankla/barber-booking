# ADR-0006: Auth.js (Credentials + JWT) และ signed link แบบ HMAC สำหรับลูกค้า/คำเชิญ

- สถานะ: Accepted (แก้ไข 2026-11-26 หลังรีวิว M1: ระบุเวอร์ชัน next-auth v4, อายุ JWT, ที่มาของ IP สำหรับ rate limit)
- วันที่: 2026-11-26

## บริบท
Owner/Staff ต้อง login ด้วยอีเมล+รหัสผ่าน (US-02) ลูกค้าไม่มีบัญชี แต่ต้องดู/ยกเลิกนัดผ่านลิงก์ในอีเมลที่เดายาก (US-13) และคำเชิญพนักงานเป็นลิงก์ใช้ครั้งเดียวหมดอายุได้ (US-03) stack ที่วางไว้คือ Auth.js

## การตัดสินใจ
**Staff/Owner**
- Auth.js สาย stable คือ **`next-auth` v4** (pin `4.24.x`, รองรับ Next 16 ใน peer deps) ไม่ใช้ Auth.js v5 (`next-auth@5`) เพราะยังเป็น beta ขัดกับกฎ "ไม่ใช้ beta/canary" ของโปรเจกต์; ใช้ผ่าน `getServerSession(authOptions)` และ route handler `app/api/auth/[...nextauth]`
- Credentials provider, session strategy `jwt` (Credentials ไม่รองรับ database session) JWT เก็บเฉพาะ `userId` (`sub`) callback `jwt` ตัด claim อื่นทิ้ง
- อายุ JWT (`maxAge`) 7 วัน แบบ sliding (v4 ต่ออายุ cookie เมื่อมีการใช้งาน) เลือกเพราะ authorization ตรวจจาก DB ทุก request ความเสียหายจาก JWT ที่ยังไม่หมดอายุจึงจำกัดอยู่ที่ "ยืนยันตัวตนว่าเป็น user นี้" เท่านั้น
- Role/membership โหลดจาก DB ทุก request ผ่าน `tenantAction` เพื่อให้การเพิกถอนสิทธิ์มีผลทันที
- Password: argon2id (`@node-rs/argon2`, m=19 MiB, t=2, p=1); login คืนข้อความเดียวกันทั้งอีเมลไม่มี/รหัสผิด และอีเมลที่ไม่มีอยู่ยังรัน verify กับ hash หลอกเพื่อไม่ให้เวลาตอบต่างกัน; rate limit ต่อ IP+อีเมล (ตาราง `rate_limits`, 5 ครั้ง/15 นาที, สำเร็จแล้วล้างตัวนับ)
- v4 ตอบ Credentials login ด้วย HTTP status เองไม่ได้ จึงมี wrapper หน้า route handler (`server/auth/route.ts`) ตอบ 429 + `Retry-After` เมื่อ key ถูกล็อกแล้ว ส่วนการนับทำแบบ atomic ใน `authorize()`
- IP ของ client สำหรับ rate limit มาจาก `clientIp()` (`src/server/auth/client-ip.ts`) ตามค่า env `TRUST_PROXY`: `none` (ค่าเริ่มต้น ไม่เชื่อ header ใดเลย ถือว่าไม่รู้ IP), `vercel` (ใช้ `x-vercel-forwarded-for` แล้วจึง `x-real-ip` ซึ่ง Vercel เขียนทับเอง ไม่ใช้ `X-Forwarded-For`), `hops:N` (เอา address ตัวที่ N นับจากขวาของ `X-Forwarded-For` คือตัวที่ proxy ที่เชื่อถือได้ N ชั้นต่อท้ายไว้ ส่วนที่ client ใส่มาเองอยู่ทางซ้ายจึงถูกข้าม) ค่าที่ไม่ใช่ IP ถือว่าไม่รู้ IP; เมื่อไม่รู้ IP ระบบข้าม limit ต่อ IP อย่างเดียว (login, signup) เพื่อไม่ให้ทุกคนใช้ bucket เดียวกันจน DoS กันเอง แต่ limit ต่อ IP+อีเมลของ login ยังทำงาน (เป็น limit ต่อบัญชี) production ต้องตั้ง `TRUST_PROXY` ให้ตรงกับที่ deploy
- Rate limit ของ login มี 2 ชั้น ตรวจก่อน argon2 ทั้งคู่: ต่อ IP 30 ครั้ง/15 นาที และต่อ IP+อีเมล 5 ครั้ง/15 นาที (สำเร็จแล้วล้างเฉพาะชั้น IP+อีเมล); สมัครร้าน (signup) จำกัดต่อ IP 5 ครั้ง/ชั่วโมง นับเฉพาะคำขอที่ผ่าน validation

**ลิงก์ลูกค้า/คำเชิญ**
- รูปแบบ `{id}.{signature}` โดย `signature = base64url(HMAC-SHA256(LINK_SECRET, kind || id || version))`, `id` เป็น uuid สุ่ม, `version` คือ `appointments.link_version` (หรือสถานะ/วันหมดอายุของ `invitations`)
- ตรวจด้วย `timingSafeEqual`; สถานะใช้แล้ว/หมดอายุ/เพิกถอนตรวจจาก DB
- ไม่เก็บ token ใน DB; เพิกถอนรายนัดโดยเพิ่ม `link_version`; เพิกถอนทั้งระบบโดยหมุน `LINK_SECRET`

## เหตุผล
- Job ที่ส่งอีเมลทีหลังต้องสร้างลิงก์ได้ ถ้าเก็บเฉพาะ hash ของ token สุ่มก็ใส่ลงอีเมลไม่ได้ และถ้าเก็บ token ดิบใน payload ของ outbox จะมี secret ค้างในตาราง HMAC ให้ลิงก์ที่คำนวณซ้ำได้โดยไม่ต้องเก็บ secret ต่อรายการ
- uuid v4 + HMAC ทำให้เดาไม่ได้ ไม่เปิดเผย ID ลำดับ (non-functional ของ mvp-scope)
- JWT stateless ใช้กับ Credentials ได้ตรงตามข้อจำกัดของ Auth.js และไม่ต้องมีตาราง session
- v4 เป็นสาย stable ที่ยังได้ security fix และ API (`getServerSession`, `next-auth/react`) นิ่ง ส่วน v5 ยังเปลี่ยน API ระหว่าง beta

## ทางเลือกที่ไม่เลือก
- **Token สุ่มเก็บ hash ใน DB**: ปลอดภัยดีและเพิกถอนง่าย แต่ต้องส่ง token ดิบให้ job ส่งเมล (ต้องเก็บดิบชั่วคราว) ซับซ้อนกว่าที่ได้
- **Database sessions / Lucia / better-auth**: ควบคุมได้มากกว่า แต่ stack ที่ตกลงไว้คือ Auth.js และ JWT เพียงพอ เนื่องจาก authorization ตรวจจาก DB อยู่แล้ว
- **Auth.js v5 (`next-auth@5` beta)**: API เข้ากับ App Router ดีกว่า (`auth()`) แต่ยังเป็น beta; ย้ายได้ภายหลังเพราะโค้ดที่แตะ next-auth อยู่ใน `server/auth/{config,session,route}.ts` และฟอร์ม login/signup/invite เท่านั้น
- **JWT อายุสั้น (เช่น 1 วัน) / มี `session_version`**: เพิกถอนได้เร็วกว่า แต่ MVP ไม่มี forgot password และ authz ตรวจ DB อยู่แล้ว จึงยังไม่คุ้ม (ดูผลที่ตามมา)
- **Magic link / OAuth**: เพิ่มงาน/พึ่งภายนอก ไม่จำเป็นต่อ MVP
- **บัญชีลูกค้า**: ตัดไป (L-07)

## ผลที่ตามมา
- JWT เพิกถอนทันทีไม่ได้ (ยกเว้นเปลี่ยน secret) แต่เนื่องจากมีแค่ `userId` และ authorization ตรวจ DB จึงเสี่ยงต่ำ; ผู้ใช้ที่ถูกลบจะไม่มี membership จึงเข้าไม่ได้
- ผู้ครอบครองลิงก์ = เข้าถึงนัดนั้นได้ จึงให้ลิงก์เห็นเฉพาะนัดนั้นและมีกฎเส้นตายยกเลิก; ลิงก์ในอีเมลจึงถือเป็น secret (หน้าตั้ง `Referrer-Policy: no-referrer`, `noindex`)
- ไม่มี forgot password/verify email ของ Owner ใน MVP: เจ้าของย้ายไป Later แล้ว (decisions.md รอบที่ 2) เมื่อทำจริงให้ใช้ token สุ่มเก็บ hash ใน DB ใช้ครั้งเดียว หมดอายุสั้น (ต่างจากลิงก์ลูกค้าเพราะไม่ต้องสร้างซ้ำจาก job) และต้องเพิกถอน session เดิมได้ (เช่น `users.session_version` ใน JWT)
- `LINK_SECRET` ต้องอยู่ใน env และไม่ commit
- rate limit ต่อ IP+อีเมลไม่กันการลองหลายอีเมลจาก IP เดียว (ซึ่งทำให้ server ต้องรัน argon2 ทุกครั้ง) ถ้าเปิด demo สาธารณะให้เพิ่ม limit ต่อ IP อย่างเดียวด้วย
