# ADR-0005: Background job ด้วย transactional outbox ใน PostgreSQL + SKIP LOCKED

- สถานะ: Accepted
- วันที่: 2026-11-26

## บริบท
ต้องส่งอีเมลยืนยัน/reminder นอก request cycle, retry ได้, ไม่ส่งซ้ำ, ไม่ส่งของนัดที่ยกเลิก และมีหน้าดูงานที่ล้มเหลว (US-15, M4); ต้อง expire hold ที่ไม่ชำระอัตโนมัติ (M5) ภาระงานต่ำ (ร้านเล็ก) ทำคนเดียวจึงอยากได้ infra น้อยที่สุดที่ clone แล้วรันได้ด้วย docker-compose

## ตัวเลือก
1. **ตาราง `notifications` เป็น outbox/คิว + worker claim ด้วย `FOR UPDATE SKIP LOCKED` (เลือก)**
2. pg-boss (คิวบน Postgres สำเร็จรูป)
3. BullMQ + Redis
4. บริการภายนอก (Inngest, Trigger.dev, Upstash QStash)
5. Vercel Cron / cron ล้วนๆ สแกนตาราง

## การตัดสินใจ
ใช้ตัวเลือก 1: enqueue เป็น `INSERT` ใน transaction เดียวกับข้อมูลธุรกิจ; ฟังก์ชัน `tick()` claim งานที่ถึงกำหนด ส่ง และบันทึกผล พร้อม retry exponential backoff (+jitter) สูงสุด `max_attempts` แล้วเป็น `failed`; `dedupe_key` unique กันซ้ำ; `tick()` ยัง sweep hold ที่หมดอายุ; รันเป็น worker process (loop) หรือผ่าน `/api/cron/tick` โดย scheduler ภายนอก; ซ่อนหลัง interface `NotificationQueue` / `EmailProvider`

## เหตุผล
- **Atomic enqueue**: จองสำเร็จ ⇔ มี row ยืนยัน+reminder; ไม่มีกรณี commit แล้ว enqueue พลาด (dual-write)
- แถวเดียวตอบโจทย์ครบ: คิว, ประวัติการส่ง, idempotency (`dedupe_key`), การยกเลิกงาน (UPDATE status), หน้างานล้มเหลว (query) — ทดสอบด้วย Postgres จริงได้ตรงๆ
- ไม่เพิ่ม infra (ไม่มี Redis); ปริมาณงานระดับร้านเล็กไม่ต้องการ throughput สูง
- โค้ดเล็ก (~150 บรรทัด) และเป็นจุดเล่าเรื่อง at-least-once/idempotency/visibility timeout ได้ชัด

## ทางเลือกที่ไม่เลือก
- **pg-boss**: เป็นทางเลือกที่ดีและสมเหตุสมผล (มี retry, cron, singleton) แต่มี schema/สถานะของตัวเองแยกจากข้อมูลธุรกิจ ทำให้ต้องซิงก์สถานะ (นัดยกเลิก → ยกเลิก job, หน้า failed) และ enqueue ใน tx เดียวกับ Drizzle ไม่ตรงไปตรงมา; **เป็น fallback**: ถ้า worker ซับซ้อนเกินคาด ให้สลับด้วย interface เดียวกัน
- **BullMQ + Redis**: ต้องเพิ่ม Redis (ต้นทุน/ความซับซ้อน deploy) และ dual-write ระหว่าง DB กับ Redis
- **Inngest/Trigger.dev/QStash**: ลดงาน worker แต่ผูกบริการภายนอก, clone แล้วรันยากขึ้น, โชว์ความเข้าใจเรื่อง job น้อยกว่า
- **Cron สแกนล้วน**: เป็นแกนของตัวเลือก 1 อยู่แล้ว (tick) แต่ไม่มีตาราง outbox จะไม่มี retry/dedupe/หน้าตรวจสอบ

## ภาคผนวก: การเรียก `tick()` บน Vercel (เพิ่มหลัง decisions.md รอบที่ 2)

### บริบท
เจ้าของเลือก live demo บน Vercel (แนวทาง ยังไม่บังคับ) Vercel ไม่มี long-running process จึงรัน `worker/index.ts` ไม่ได้ ต้องมีตัวเรียก `/api/cron/tick` เป็นระยะ ความถี่ที่ต้องการ:
- **Reminder**: ส่งล่วงหน้า 24 ชม. คลาดเคลื่อนระดับ 1-5 นาทียอมรับได้
- **เมลยืนยันการจอง**: ลูกค้าคาดว่าได้ภายในไม่กี่วินาทีถึงนาที
- **Hold หมดอายุ**: ความถูกต้องไม่พึ่ง scheduler อยู่แล้ว (lazy sweep ตอนจอง + availability ถือว่า hold ที่เลย `hold_expires_at` ว่าง, ADR-0002/0007) scheduler แค่เก็บกวาดสถานะให้ dashboard/รายงานตรง

### ตัวเลือก (ข้อมูลเงื่อนไขแพลตฟอร์ม ณ ตอนเขียน ต้องตรวจซ้ำตอนทำ T5.12)

| ตัวเลือก | ข้อดี | ข้อเสีย |
|---|---|---|
| A. Vercel Cron บน Hobby | ตั้งใน `vercel.json` ไม่ต้องมีบัญชีอื่น, ฟรี | จำกัดวันละครั้งและเวลาเรียกไม่แม่น ใช้กับ reminder/เมลยืนยันไม่ได้ |
| B. Vercel Pro + Vercel Cron ทุก 1 นาที | ตั้งค่าง่ายที่สุด อยู่ในแพลตฟอร์มเดียว, Vercel แนบ `Authorization: Bearer CRON_SECRET` ให้เอง, log อยู่ที่เดียว | มีค่าใช้จ่ายรายเดือนต่อสมาชิกทีม (ไม่คุ้มสำหรับ demo portfolio), ความละเอียดยังเป็นรายนาที |
| C. Scheduler ภายนอกฟรี (เช่น cron-job.org) เรียก `POST /api/cron/tick` ทุก 1 นาที พร้อม header secret | ฟรี, ทุก 1 นาที, ตั้งค่าผ่านเว็บไม่มีโค้ดเพิ่ม, ใช้ endpoint เดียวกับ B จึงสลับไป B ได้โดยไม่แก้โค้ด | เพิ่มบัญชีภายนอก 1 ที่ (secret อยู่ในบริการนั้น), ไม่มี SLA, timeout ของคำขอสั้น (~30 วินาที) ต้องคุมเวลาต่อรอบ |
| D. GitHub Actions `schedule` | ฟรี, อยู่ในรีโพเดียวกัน | ถี่สุด 5 นาทีและมักดีเลย์มาก, workflow ตามเวลาถูกปิดอัตโนมัติเมื่อรีโพไม่มีความเคลื่อนไหวนาน ไม่เหมาะเป็นตัวหลัก |
| E. Cloudflare Workers Cron Trigger / Upstash QStash schedule | ฟรี (ตามโควตา), แม่นระดับนาที | Worker ต้องเขียนโค้ด/deploy อีกที่; QStash โควตาฟรีรายวันอาจไม่พอเรียกทุกนาที; ซับซ้อนกว่า C โดยไม่ได้อะไรเพิ่มสำหรับ demo |
| F. ย้ายไป Fly.io/Railway/Render รัน worker loop | ใช้ worker เดิมตรงๆ ความถี่ 5 วินาที | ขัดกับแนวทาง Vercel ของเจ้าของ และ free tier ไม่แน่นอน |

### การตัดสินใจ
เลือก **C (cron-job.org ทุก 1 นาที)** ร่วมกับ **การเรียก `tick()` แบบ best-effort หลัง commit** และ **lazy sweep ของ hold ที่มีอยู่แล้ว**:
1. `/api/cron/tick` รับทั้ง `GET` (รูปแบบของ Vercel Cron) และ `POST`, ตรวจ `Authorization: Bearer {CRON_SECRET}` ด้วย constant-time compare, ไม่รับ secret ทาง query string (หลุดไปใน log), ไม่ได้ตั้ง `CRON_SECRET` = ตอบ 503 (fail closed)
2. `tick()` มี **time budget** (เช่น 20 วินาที ต่ำกว่า timeout ของ scheduler และ `maxDuration` ของ function) และ batch จำกัด เมื่อหมดเวลาหยุดหยิบงานใหม่ งานที่เหลือรอรอบถัดไป; การเรียกซ้อนกันปลอดภัยเพราะ `SKIP LOCKED`
3. หลัง transaction ที่ enqueue (จอง, ยกเลิก, webhook ชำระ) commit แล้ว เรียก `after(() => tick({ budgetMs: 5000 }))` ของ Next.js (บน Vercel ทำงานผ่าน `waitUntil`) ให้เมลยืนยันออกแทบทันที ถ้าพลาดหรือถูกตัด งานยังอยู่ใน outbox และ cron รอบถัดไปเก็บให้ จึงไม่กระทบความถูกต้อง
4. Local/docker ยังใช้ `worker/index.ts` เหมือนเดิม; ทุกเส้นทางเรียก `tick()` ตัวเดียวกัน
5. ถ้าภายหลังมีงบ: เปลี่ยนเป็น B โดยเพิ่ม `vercel.json` แล้วปิดงานใน cron-job.org ไม่ต้องแก้โค้ด

เหตุผล: เป็นทางที่ฟรีและเรียบง่ายที่สุดที่ได้ความถี่ 1 นาที ไม่เพิ่มโค้ดหรือ infra ที่ต้องดูแล (มีแค่ตั้งค่างานบนเว็บ) และไม่ผูกกับแพลตฟอร์ม เพราะ endpoint เดียวกันใช้ได้ทั้ง B, C และ scheduler อื่น

### ผลที่ตามมาของภาคผนวก
- ความหน่วงของ reminder สูงสุด ~1 นาที + time budget; เมลยืนยันปกติภายในไม่กี่วินาที (จาก `after()`) และไม่เกิน ~1 นาทีถ้า `after()` พลาด
- ถ้า cron-job.org ล่ม: hold ยังถูกต้อง (lazy sweep), เมลยืนยันยังออกผ่าน `after()`, reminder ค้างจนกว่า scheduler กลับมา (ส่งช้าแต่ไม่หาย) ยอมรับได้สำหรับ demo; `docs/deploy.md` ต้องบอกวิธีตรวจ (หน้า failed jobs + `next_attempt_at` ที่ค้าง)
- Database ต้องเป็น Postgres ที่ใช้กับ serverless ได้และมี `btree_gist` (เช่น Neon) ใช้ pooled connection แบบ transaction mode ได้เพราะ `withTenant` ใช้ `set_config(..., true)` อยู่แล้ว (ADR-0003)

## ผลที่ตามมา
- ความหมายการส่ง at-least-once: ซ้ำได้เฉพาะ crash ระหว่างส่งสำเร็จกับบันทึกผล; ลดผลด้วย `Message-ID` คงที่ต่อ notification และการ claim ด้วย lock; ยอมรับ
- งานค้าง `processing` เกิน 5 นาที ถูกหยิบใหม่ (visibility timeout)
- ต้องมีตัวเรียก `tick()` เป็นระยะ: local ใช้ worker process, Vercel ใช้ scheduler ภายนอก + `after()` (ภาคผนวกข้างบน)
- ความถี่ polling ~5 วินาที ทำให้เมลยืนยันถึงช้าได้สูงสุดระดับนั้น (รับได้); ถ้าต้องการทันที เพิ่ม `LISTEN/NOTIFY` ภายหลัง
- ต้องเขียน test ครบ: ส่งครั้งเดียวแม้ tick พร้อมกัน, retry/backoff, ไม่ส่งนัดที่ยกเลิก, งานค้างถูกกู้
