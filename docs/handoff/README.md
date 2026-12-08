# Handoff: Claude ↔ GPT desktop

ทีมทำงานของโปรเจกต์นี้แบ่งเป็น

| บทบาท | ใคร | ทำอะไร |
|---|---|---|
| PO, Dev Lead | Claude | เขียนใบงาน, ตัดสินใจเรื่องสถาปัตยกรรม, ตรวจงาน, รันชุดตรวจซ้ำ, commit |
| DEV, QA | GPT desktop (Codex) | ทำตามใบงาน แก้ไฟล์ในโปรเจกต์ เขียนรายงาน |
| เจ้าของโปรเจกต์ | คุณ | ส่งใบงานให้ GPT, ตัดสินใจเรื่องที่ทีมถาม |

## ขั้นตอน

1. Claude เขียนใบงานไว้ที่ `docs/handoff/tasks/<ID>.md` (เช่น `DEV-001`, `QA-001`)
2. คุณเปิด GPT desktop (Codex) ที่โฟลเดอร์ `E:\Project\barber-booking` แล้วพิมพ์แค่ `ทำงานต่อ`
   GPT จะหยิบใบงานแรกที่สถานะ `รอ GPT` ในตารางด้านล่างเอง (หรือพิมพ์ `ทำ <ID>` เพื่อเลือกใบงาน)
3. GPT ทำงาน แล้วเขียนรายงานไว้ที่ `docs/handoff/reports/<ID>.md`
4. คุณบอก Claude ว่า `GPT เสร็จแล้ว`
5. Claude อ่านรายงาน ตรวจ diff รันชุดตรวจทั้งหมดซ้ำ แล้ว commit หรือเขียนใบงานแก้ (`<ID>-fix1`)

### ส่งงานอัตโนมัติ (Codex CLI)

Claude สั่งงานให้ Codex เองได้จาก terminal โดยไม่ต้องให้คุณพิมพ์:

```
codex exec -C . -s workspace-write -c sandbox_workspace_write.network_access=true -o docs/handoff/reports/<ID>.last.txt "ทำ <ID>"
```

- ใช้บัญชี ChatGPT เดียวกับแอป desktop (`codex login status`)
- `network_access=true` เพราะ integration test ต้องต่อ Postgres ที่ localhost
- คุณยังสั่งเองใน GPT desktop ได้เหมือนเดิมด้วย `ทำงานต่อ`

กฎของ GPT อยู่ใน [AGENTS.md](../../AGENTS.md) (Codex อ่านไฟล์นี้เอง)

## สถานะใบงาน

| ID | เรื่อง | สถานะ |
|---|---|---|
| DEV-001 | ทำฐาน antd ให้เสร็จ (ADR-0008, AppShell, settings, คู่มือย้ายหน้า) | เสร็จ (4d82a2a) |
| DEV-002 | ย้ายหน้า auth, หน้าแรกหลังบ้าน, ทีมงาน, 403 ไป antd | เสร็จ |
| DEV-002-fix1 | แก้ /app/{slug} 500 (antd ใน Server Component), คอมเมนต์ที่หาย | เสร็จ |
| DEV-003 | ย้ายหน้าบริการ, ช่าง, ตารางเวลา, วันหยุดไป antd | เสร็จ (1039457) |
| DEV-004 | T2.9 availability service + public API | เสร็จ |
| DEV-004-fix1 | เขียน integration test ที่ค้าง, isolation matrix, ข้อความ error ไทย | เสร็จ |
| QA-001 | ทดสอบ availability API (isolation, DST, ขอบเวลา, rate limit) | เสร็จ (พบบั๊ก 1 → DEV-004-fix2) |
| DEV-004-fix2 | query key ซ้ำได้ 400 (field ไม่รู้จักให้ผ่าน), log error 500 ของ availability route | เสร็จ |
| DEV-005 | T2.10 หน้าจองสาธารณะ /{slug} ดูอย่างเดียว (ไม่ใช้ antd) | เสร็จ |
| DEV-005-fix1 | hydration mismatch ลิงก์ที่มีการเลือก, ข้อความขัดกัน, ปุ่มต่อไป, เอา luxon ออกจาก bundle, title | เสร็จ |
| DEV-006 | T2.11 seed M2 และตรวจ M2 DoD | เสร็จ |
| QA-002 | ทดสอบยอมรับ M2 แบบ e2e (Playwright + axe) | เสร็จ (พบบั๊ก 2 → DEV-007) |
| DEV-007 | แก้ seed ช่วงพักผิดกฎ, checkbox label ซ้อน, test:e2e ค้าง, เอา test.fail ออก | เสร็จ |
| DEV-008 | T3.1 schema นัดหมาย + exclusion constraint (migration 0005) | เสร็จ |
| DEV-008-fix1 | คืน predicate กัน slot เป็น pending_payment+confirmed, test DB เทียบ engine | เสร็จ |
| DEV-009 | T3.2 state machine + T3.3 bookAppointment + ต่อ availability | เสร็จ |
| QA-003 | ทดสอบ harness การจองพร้อมกัน 50 รอบ | หยุดกลางทาง (โควตา Codex หมด) → DEV-009-fix1 |
| DEV-009-fix1 | deadlock 40P01 หลุด + CONFLICT แทน SLOT_TAKEN + ซ่อม harness QA-003 | รอ GPT (โควตาคืน 26 ธ.ค.) |
| DEV-010 | T3.4 public POST API จองนัด | รอ QA-003 |
| DEV-011 | T3.5 ฟอร์มจอง + หน้ายืนยัน (ไม่ใช้ antd) | รอ DEV-010 |
| DEV-012 | T3.7 เตือนนัดชนวันหยุด + กันเปลี่ยน timezone | รอ QA-003 |
| DEV-013 | T3.8 เอกสาร booking-concurrency.md (อังกฤษ) | รอ QA-003 |
| QA-004 | ทดสอบยอมรับ M3 แบบ e2e | รอ DEV-011, DEV-012, DEV-013 |

สถานะที่ใช้: `รอ GPT` → `GPT กำลังทำ` → `รอ Claude ตรวจ` → `เสร็จ (<commit>)` หรือมีใบงานแก้



