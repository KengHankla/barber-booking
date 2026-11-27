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
| DEV-003 | ย้ายหน้าบริการ, ช่าง, ตารางเวลา, วันหยุดไป antd | รอ GPT |

สถานะที่ใช้: `รอ GPT` → `GPT กำลังทำ` → `รอ Claude ตรวจ` → `เสร็จ (<commit>)` หรือมีใบงานแก้
