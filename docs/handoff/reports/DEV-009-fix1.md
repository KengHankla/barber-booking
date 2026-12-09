# DEV-009-fix1

## 1. สรุปสิ่งที่ทำ

ตรวจและต่อยอดการแก้ไขของ Claude ตาม ADR-0002 การจองตรวจ booking rules แยกจากการทับนัดเดิม และอ่าน idempotency key อีกครั้งเมื่อ availability เห็นนัดที่เพิ่ง commit ระหว่างคำขอ การ INSERT ระบุ exclusion constraint ใน `ON CONFLICT ON CONSTRAINT … DO NOTHING` ให้ PostgreSQL จัดการการแข่งขันบนช่วงเวลาทับกัน คง savepoint, retry `40P01` ช่างเดิมได้สูงสุด 3 ครั้ง และ fallback ไปช่างถัดไปสำหรับ “ใครก็ได้” ใช้ exclusion constraint เดิมโดยไม่มี app lock และใช้ isolation level เดิม

## 2. ไฟล์ที่สร้างหรือแก้

- `src/server/modules/appointments/book.ts` เพิ่ม replay ที่ pre-check, ระบุ conflict target และบันทึก bounded retry ด้วย debug log
- `src/server/db/errors.ts` และ `src/server/modules/appointments/errors.ts` ตรวจงานเดิมของ Claude ที่เพิ่ม `40P01` และ `VALIDATION` สำหรับ field `startsAt`
- `tests/integration/booking.test.ts` ตรวจ `VALIDATION`, `SLOT_TAKEN`, replay หลัง commit และ replay ที่ commit คั่นระหว่าง lookup กับ availability
- `tests/integration/concurrency/booking.test.ts` และ `tests/helpers/parallel.ts` คงทั้ง 7 scenario ให้ barrier รอผลครบก่อนเริ่มรอบถัดไป พร้อมบันทึก seed, SQLSTATE, เวลา และจำนวน retry จริง
- `e2e/m2.spec.ts` ปรับ smoke test ตารางงานให้เลือกวันทำงานก่อนวันหยุดใน fixture
- `docs/schema.md` และ `README.md` บันทึกการจัดการ deadlock และการตั้งค่า PostgreSQL สำหรับ setup ในเครื่อง
- `docs/handoff/README.md` และรายงานนี้บันทึกสถานะงาน

## 3. ผลคำสั่งตรวจ

| คำสั่ง | ผลจริง |
| --- | --- |
| `pnpm lint` | exit 0 (`eslint . --max-warnings=0`) |
| `pnpm typecheck` | exit 0 (`tsc --noEmit`) |
| `pnpm format:check` | All matched files use Prettier code style! |
| `pnpm test` | Test Files 38 passed (38), Tests 646 passed (646), Duration 10.63s |
| `pnpm test:integration` | Test Files 21 passed (21), Tests 326 passed (326), Duration 64.16s ในรอบแรก ผ่านครบ 20 ครั้งต่อเนื่อง ครั้งที่ 2–20 ใช้ 50.06–52.32s |
| `pnpm test:coverage` | Test Files 38 passed (38), Tests 646 passed (646), Statements 31.93%, Branches 31.03%, exit 0 |
| `pnpm build` | Compiled successfully in 3.1s, exit 0 |
| `pnpm seed` | Seeded 2 shops:, exit 0 หลัง integration แต่ละรอบที่จบแล้ว |
| `pnpm test:e2e` | ครั้งแรก 1 failed, 7 passed (1.5m) เพราะวันพุธที่เลือกตรงกับวันหยุดของร้านใน fixture คาด `10:30` แต่ได้ `[]` ครั้งที่สอง 1 failed, 7 passed เนื่องจาก Ant Design Select render เฉพาะตัวเลือกใกล้ค่าที่เลือก ปรับให้ใช้ keyboard แล้วครั้งสุดท้าย 8 passed (34.2s), exit 0 |

Integration ก่อนแก้ได้ 1 failed, 325 passed (326), Duration 217.57s ไฟล์ concurrency ใช้ 180.05s พบ deadlock 1,834 ครั้ง และ idempotency scenario ล้ม 5 รอบ ครั้งถัดมาพบ SQLSTATE `42601` จากวงเล็บที่ Drizzle เติมเมื่อ interpolate builder จึงใช้ `getSQL()` กับ INSERT โดยตรง ทั้งสองครั้ง seed คืนข้อมูลสำเร็จ และไม่นับในตารางรอบผ่าน

## 4. วิธีที่ตรวจด้วยมือ

เชื่อม PostgreSQL ที่ `localhost:5432` และรัน `SHOW deadlock_timeout` ได้ `100ms` ใช้ production server พอร์ต 3101 ตรวจด้วย curl และ cookie jar หลัง login ผ่าน credentials ทั้งสอง role ได้ HTTP 200 ที่ /app/suaijai ส่วน /app/suaijai/services ได้ Owner 200 และ Staff 403 ตรวจ server log แล้วพบเฉพาะ warning เรื่อง NO_COLOR รอบสุดท้ายบน Windows ต้องหยุดเฉพาะ process พอร์ต 3101 ที่ Playwright เปิดหลัง test จบเพื่อให้คำสั่งคืน exit code

## 5. สิ่งที่ยังต้องตรวจ

ผ่านเกณฑ์ตรวจครบ คง fallback สำหรับ 40P01 ไว้ แต่รอบวัดผลหลังแก้ไม่พบ deadlock จึงไม่ได้กระตุ้นเส้นทาง fallback ในรอบนั้น

## 6. นอกขอบเขตและความเสี่ยง

ปริมาณ contention สูงเมื่อหลาย transaction พยายาม INSERT บนช่างและช่วงเวลาเดียวกันพร้อมกัน โดยเฉพาะ “ใครก็ได้” ที่คำขอเรียงช่างตามจำนวนการจองและ `sort_order` เดียวกัน การระบุ exclusion constraint เป็น conflict target ให้ PostgreSQL จัดการโดยตรงและยังจำแนก unique violation ของ reference code และ idempotency key ได้ ค่า timeout ของ test คง 300 วินาทีต่อ scenario เพื่อเผื่อเครื่องโหลดสูง

### ผล integration ต่อเนื่อง

รอบแรกใช้คำสั่งตาม package script รอบถัดไปเพิ่ม `--silent=false` แต่ default reporter ยังซ่อน console ของ test ที่ผ่าน จึงเก็บตัวนับแยกด้วย verbose reporter หลังชุดเต็มรอบที่ 20 ใช้ 20 รอบต่อ scenario และ 20 คำขอจองต่อรอบ

| ครั้ง | ผล | เวลา | Deadlock และ retry | Seed |
| --- | --- | --- | --- | --- |
| 01 | exit 0, Test Files 21 passed (21), Tests 326 passed (326) | Duration 64.16s | Reporter ไม่แสดง console ของ test ที่ผ่าน | exit 0 |
| 02 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  52.32s (transform 723ms, setup 0ms, import 12.30s, tests 36.07s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 03 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  52.03s (transform 724ms, setup 0ms, import 12.45s, tests 35.54s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 04 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.99s (transform 713ms, setup 0ms, import 12.47s, tests 35.54s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 05 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.10s (transform 701ms, setup 0ms, import 12.13s, tests 35.04s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 06 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.96s (transform 723ms, setup 0ms, import 12.25s, tests 35.82s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 07 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.67s (transform 687ms, setup 0ms, import 12.27s, tests 35.52s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 08 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.25s (transform 723ms, setup 0ms, import 12.26s, tests 35.13s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 09 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.90s (transform 698ms, setup 0ms, import 12.08s, tests 34.96s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 10 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.82s (transform 706ms, setup 0ms, import 12.12s, tests 34.88s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 11 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.29s (transform 728ms, setup 0ms, import 12.24s, tests 35.20s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 12 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  51.32s (transform 700ms, setup 0ms, import 12.22s, tests 35.17s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 13 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.74s (transform 712ms, setup 0ms, import 12.11s, tests 34.73s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 14 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.51s (transform 705ms, setup 0ms, import 11.97s, tests 34.63s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 15 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.06s (transform 692ms, setup 0ms, import 11.91s, tests 34.31s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 16 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.19s (transform 679ms, setup 0ms, import 11.85s, tests 34.51s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 17 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.45s (transform 691ms, setup 0ms, import 12.15s, tests 34.44s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 18 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.32s (transform 698ms, setup 0ms, import 11.95s, tests 34.55s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 19 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.22s (transform 688ms, setup 0ms, import 11.94s, tests 34.46s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |
| 20 | exit 0; Test Files  21 passed (21); Tests  326 passed (326) | Duration  50.53s (transform 708ms, setup 0ms, import 12.01s, tests 34.64s, environment 2ms) | ดูรอบวัดผลแยก | exit 0 |

### ผลวัด concurrency ด้วย verbose reporter

รัน `pnpm test:integration tests/integration/concurrency/booking.test.ts --reporter=verbose --silent=false` หลังรอบที่ 20 จบ ได้ `Test Files 1 passed (1)`, `Tests 7 passed (7)`, `Duration 16.74s` โดยตัวไฟล์ใช้ 15.28s และ `pnpm seed` คืนข้อมูลสำเร็จ (`Seeded 2 shops:`, exit 0)

| Scenario | รอบ | คำขอต่อรอบ | ผลที่ตรวจ | เวลา | Retry |
| --- | ---: | ---: | --- | ---: | ---: |
| ช่างเดียวและ slot เดียว | 20 | 20 | สำเร็จ 1 คำขอ อีก 19 ได้ SLOT_TAKEN | 1.90s | 0 |
| นัดซ้อนบางส่วน | 20 | 20 | สำเร็จ 2 คำขอและช่วงเวลาของทั้งคู่ไม่ทับกัน | 1.90s | 0 |
| “ใครก็ได้” มีช่าง 4 คน | 20 | 20 | สำเร็จ 4 คำขอ กระจายคนละช่าง | 3.44s | 0 |
| ยกเลิกชนกับจองใหม่ | 20 | 20 และยกเลิก 1 | มีนัดทดแทน 0–1 นัด ตามลำดับ commit | 1.93s | 0 |
| Idempotency key เดียวกัน | 20 | 20 | ทั้ง 20 คำขอได้ reference เดียวกันและมีนัดเดียว | 1.33s | 0 |
| สองร้านจองช่วงเวลาเดียวกัน | 20 | 20 (ร้านละ 10) | สำเร็จร้านละ 1 คำขอ | 2.12s | 0 |
| Hold หมดอายุและ hold ที่ยังใช้งาน | 20 | 20 (slot ละ 10) | นัดใหม่ลง slot ที่หมดอายุ และ hold ที่ยังใช้งานคง pending_payment | 1.99s | 0 |

PostgreSQL รายงาน `20 rounds per scenario, 0 PostgreSQL deadlock(s) detected, 0 booking retries` ไม่มี `it.fails` หรือ `it.skip` ในไฟล์ concurrency
