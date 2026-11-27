# DEV-002-fix1: แก้หน้าที่ 500 และของที่ตกหล่นจาก DEV-002

- บทบาท: DEV
- Branch: `feat/m2-availability` (ห้ามสลับ ห้าม commit)
- รายงานที่: `docs/handoff/reports/DEV-002-fix1.md`
- ต่อจากงาน DEV-002 ที่ยังไม่ commit อยู่ใน working tree (อย่าย้อนงานนั้น)

## บั๊กที่ Claude เจอตอนตรวจ

1. **`/app/[tenantSlug]` ได้ HTTP 500 ทั้ง Owner และ Staff** (ร้ายแรง)
   - log: `Element type is invalid: expected a string ... but got: undefined`
   - สาเหตุ: `src/app/app/[tenantSlug]/page.tsx` และ `src/app/app/page.tsx` เป็น Server Component แต่ใช้ `Typography.Title` / `Typography.Text` / `Typography.Paragraph` ของ antd ใน Server Component ตัว import จาก client module เป็น client reference จึงไม่มี property ย่อย (ค่าเป็น undefined)
   - ทำซ้ำ: login เป็น `owner@suaijai.example.com` แล้วเปิด `/app/suaijai` (ดูวิธีใน AGENTS.md หัวข้อ "Checking pages that need login")
   - แก้: ห้ามใช้ sub-component แบบ `X.Y` ของ antd ใน Server Component ทางเลือกที่แนะนำ: สร้าง `src/components/admin/typography.tsx` (`'use client'`) export `Title`, `Text`, `Paragraph` แล้วใช้ในหน้า server หรือย้ายส่วนนั้นเป็น client component
   - กันไม่ให้เกิดอีก: เพิ่ม test ใน `tests/unit/` (แบบเดียวกับ import-boundaries) ที่สแกนไฟล์ `.tsx` ที่ import จาก `antd` และไม่มี `'use client'` แล้วล้มถ้าพบรูปแบบ `<Ident>.<Ident>` ของ component antd
2. **คอมเมนต์อธิบายหายไป 6 จุด** ใน LoginForm, SignupForm และหน้า 403 เดิม ใส่กลับในตำแหน่งที่ยังตรงกับโค้ด:
   - `/** Same-origin path only (mirrors server/auth/route.ts safeCallbackPath). */` เหนือ `safePath`
   - `// Countdown while rate limited; the button is disabled until it reaches 0.` เหนือ useEffect นับถอยหลัง
   - `/** ASCII-only slug suggestion from the shop name (Thai names give nothing; user types it). */`
   - `// Debounced availability check of the slug; only the latest request may update the state.`
   - `/** E403 (screens.md), rendered with HTTP 403 when a page calls forbidden(). */` ใน `src/app/app/forbidden.tsx`
   - อย่าบีบโค้ดหลายบรรทัดให้เหลือบรรทัดเดียวเพื่อให้สั้น ให้คงรูปแบบอ่านง่ายเหมือนเดิม
3. **คอมเมนต์ล้าสมัย** ใน `src/server/auth/tenant-context.ts` บรรทัดที่อ้าง `app/forbidden.tsx` ให้เปลี่ยนเป็น `app/app/forbidden.tsx`

## เสร็จเมื่อ

- ชุดตรวจทั้งหมดใน AGENTS.md ผ่าน และรัน `pnpm seed` แล้ว
- ตรวจด้วย `pnpm start -p 3100` + curl แบบ login (AGENTS.md): Owner และ Staff เปิด `/app/suaijai` ได้ 200; Owner เปิด `/app/suaijai/members` ได้ 200; Staff ได้ 403; `/app/kiwi-cuts/members` ได้ 404 สำหรับคนของร้านสวยใจ
- ใส่ผล curl จริงในรายงาน
