# Design Tokens, Components และข้อกำหนด Accessibility/Responsive

หมายเหตุ: ฉบับแรกกำหนด tokens ด้วยแนวทางปกติเพราะตอนนั้นไม่มี skill `frontend-design`; รอบปรับตาม `decisions.md` รอบที่ 2 ได้ทบทวนด้วย skill นี้แล้ว ไม่เปลี่ยนค่าสี/ฟอนต์ (ทิศทาง plum rose บนพื้นอุ่นอมชมพูยังเฉพาะกับร้านเสริมสวย และไม่ใช่โทน cream + terracotta ที่เป็นค่า default) ข้อเสนอเล็กน้อยจากการทบทวน: ข้อความ meta ใน wireframe ที่คั่นด้วย " · " (เช่น บริการ · พนักงาน) ให้ Dev แสดงเป็น 2 บรรทัดหรือ label แยกเมื่อทำได้ เพื่ออ่านง่ายกว่าและไม่ดูเป็น template; ค่า contrast ด้านล่างคำนวณด้วยสูตร WCAG แบบประมาณ Dev ควรตรวจซ้ำด้วยเครื่องมือก่อน release

## ทิศทางภาพ (สั้นๆ)
- อารมณ์: อบอุ่น สะอาด เป็นมิตรกับร้านเสริมสวย/ตัดผม ไม่ดู "ระบบองค์กร" แต่ต้องอ่านง่ายสำหรับ Owner ที่ไม่ใช่สาย IT
- สีหลักเป็นม่วงกุหลาบเข้ม (plum rose) บนพื้น warm off-white; หลีกเลี่ยงชมพูอ่อนเพราะ contrast ต่ำกับตัวอักษรขาว
- หน้าลูกค้าและหลังบ้านใช้ token ชุดเดียวกัน (ไม่มี branding ต่อร้าน เพราะเป็น Later: L-11) เพื่อให้ implement ได้เร็ว
- เหตุผลที่ใช้ CSS variables: รองรับ dark mode หรือ branding ต่อร้านในอนาคตโดยไม่รื้อ component

---

## 1. สี (Color)

### Brand / Neutral
| Token | ค่า | ใช้กับ | Contrast (โดยประมาณ) |
|---|---|---|---|
| `--color-primary-600` | `#9D2F5B` | ปุ่มหลัก, ลิงก์, ตัวเลือกที่เลือก | ขาวบนสีนี้ ~7.0:1 |
| `--color-primary-700` | `#7E2349` | hover/pressed | ~9.5:1 กับขาว |
| `--color-primary-100` | `#F7E6ED` | พื้นรอง, สถานะเลือก (พร้อมขอบ primary) | ข้อความ ink บนสีนี้ > 12:1 |
| `--color-ink-900` | `#1F1A1D` | ข้อความหลัก | > 15:1 บน bg/surface |
| `--color-ink-600` | `#655D62` | ข้อความรอง, helper text | ~6.4:1 บนขาว, ~6.0:1 บน bg |
| `--color-border-strong` | `#8A8187` | ขอบ input/ปุ่ม outline (UI component ต้อง >= 3:1) | ~3.8:1 บนขาว |
| `--color-border-subtle` | `#E4DDE0` | เส้นแบ่งตกแต่ง (ไม่ใช้เป็นขอบ input) | ตกแต่งเท่านั้น |
| `--color-bg` | `#FBF8F6` | พื้นหลังหน้า | |
| `--color-surface` | `#FFFFFF` | การ์ด, ฟอร์ม | |
| `--color-focus-ring` | `#1F5FD1` | focus indicator ทุกองค์ประกอบ | >= 3:1 กับทั้งพื้นขาวและพื้น primary |

### Semantic / Status
ต้องใช้คู่กับไอคอน + ข้อความเสมอ (ห้ามใช้สีอย่างเดียวสื่อสถานะ - WCAG 1.4.1)

| Token (fg / bg) | fg | bg | ใช้กับ |
|---|---|---|---|
| `--status-confirmed` | `#1E6B3A` | `#E3F3E8` | ยืนยันแล้ว, success |
| `--status-completed` | `#2B4C9B` | `#E6ECFA` | เสร็จสิ้น |
| `--status-noshow` | `#8A3B00` | `#FDEBD9` | ไม่มา |
| `--status-cancelled` | `#5A5256` | `#EEE9EB` | ยกเลิกแล้ว (เป็นกลาง ไม่ใช่ error) |
| `--status-hold` | `#7A4B00` | `#FFF3D6` | รอชำระมัดจำ, warning (รวม banner "slot ถูกจองแล้ว" และ "ชำระเงินแล้ว แต่เวลานี้ไม่ว่างแล้ว" / "ต้องคืนเงินมัดจำ" ของ `refund_required`) |
| `--color-danger` | `#B3261E` | `#FCE8E6` | error validation/ระบบ, ปุ่มทำลาย (~6.5:1 กับขาว) |
| `--color-info` | `#1F5FD1` | `#E6EEFB` | ข้อความแจ้ง เช่น "โหมดทดสอบ" |

คู่ fg/bg ทั้งหมดต้องผ่าน >= 4.5:1 (ที่คำนวณคร่าวๆ ได้ประมาณ 5.5-7:1) ต้องตรวจจริงก่อนใช้
เหตุผลที่ "slot ถูกจองแล้ว" ใช้ warning แทน danger: ไม่ใช่ความผิดพลาดของผู้ใช้ ลดความรู้สึกถูกตำหนิ

---

## 2. Typography (รองรับภาษาไทย)

- Font family: `"IBM Plex Sans Thai", "Noto Sans Thai", "Sarabun", system-ui, -apple-system, "Segoe UI", sans-serif`
  - เหตุผล: IBM Plex Sans Thai มีทั้งชุดอักษรไทยและละติน น้ำหนักเสมอกัน ตัวเลขอ่านชัดในตารางเวลา; มี fallback เพื่อไม่ให้ตกไปเป็น font ที่ไม่มีอักษรไทย
  - โหลดแบบ self-host, `font-display: swap`, subset `thai` + `latin`, เฉพาะ weight 400/500/600 เพื่อลดขนาด
- `line-height` ต้องสูงกว่าภาษาอังกฤษ เพราะสระ/วรรณยุกต์ซ้อนบน-ล่างถูกตัดง่าย: body 1.6, heading 1.35 ห้ามตั้งต่ำกว่า 1.3 และห้ามใช้ `overflow:hidden` ที่ความสูงคงที่กับข้อความไทย
- ห้ามใช้ `letter-spacing` ติดลบ/ไม่ใช้ `text-transform: uppercase` กับข้อความไทย (ไทยไม่มีตัวพิมพ์ใหญ่)
- การตัดคำ: ภาษาไทยไม่มีช่องว่างระหว่างคำ ใช้ `overflow-wrap: anywhere` สำหรับชื่อลูกค้า/อีเมลยาวและ `word-break: normal` + `lang="th"` บน `<html>` เพื่อให้เบราว์เซอร์ตัดคำไทยตามพจนานุกรม
- ตัวเลข: ใช้เลขอารบิกในเวลา/ราคา; ตัวเลขเวลาใช้ `font-variant-numeric: tabular-nums` เพื่อให้ตารางตรงแนว
- ปี: ใช้ พ.ศ. ในทุกหน้าจอ อีเมล และรายงาน (`decisions.md` รอบที่ 2) จัดรูปแบบวันที่ผ่าน `Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone: shopTz })` ทุกครั้ง (ระบุ `ca-buddhist` ชัดเจน ไม่พึ่งค่า default ของ runtime) ห้ามจัดรูปแบบเองหรือบวก 543 เองเพื่อกัน timezone/ปีผิด; ค่าใน `<time datetime>` ยังเป็น ISO 8601 (ค.ศ.) ตามมาตรฐาน

### Type scale (mobile / >=768px)
| Token | ขนาด | น้ำหนัก | line-height | ใช้กับ |
|---|---|---|---|---|
| `--text-display` | 28 / 32px | 600 | 1.3 | หัวหน้าสำเร็จ, ตัวเลข KPI |
| `--text-h1` | 22 / 26px | 600 | 1.35 | หัวหน้า |
| `--text-h2` | 18 / 20px | 600 | 1.4 | หัวข้อส่วน |
| `--text-body` | 16px | 400 | 1.6 | เนื้อหา, ฟอร์ม (>= 16px เพื่อกัน iOS zoom เมื่อโฟกัส input) |
| `--text-body-strong` | 16px | 500-600 | 1.6 | ชื่อบริการ, เวลา |
| `--text-small` | 14px | 400 | 1.55 | helper text, badge, metadata (ห้ามเล็กกว่า 14px) |

---

## 3. Spacing, ขนาด, รูปทรง

- Spacing scale (base 4px): `--space-1:4  --space-2:8  --space-3:12  --space-4:16  --space-5:20  --space-6:24  --space-8:32  --space-10:40  --space-12:48`
- Page padding แนวนอน: 16px (mobile), 24px (tablet), 32px (desktop); เนื้อหาหน้าลูกค้า max-width 480px กึ่งกลาง (และ 640px เมื่อมีปฏิทินกว้าง); dashboard max-width 1200px
- Touch target ขั้นต่ำ: 44x44px (ปุ่ม, slot, แถวที่แตะได้, ช่อง checkbox/radio ที่รวม label) ระยะห่างระหว่าง target >= 8px
- Radius: `--radius-sm:6  --radius-md:10  --radius-lg:16  --radius-pill:999`
- Elevation: `--shadow-card: 0 1px 2px rgb(31 26 29 / .08)`; `--shadow-sheet: 0 -4px 16px rgb(31 26 29 / .16)` (bottom sheet, sticky CTA)
- Border width: 1px ปกติ, 2px สำหรับ selected state และ focus
- Z-index: base 0, sticky 10, dropdown 20, modal/sheet 30, toast 40
- Motion: `--duration-fast:120ms  --duration-base:200ms` easing `ease-out`; เคารพ `prefers-reduced-motion: reduce` (ปิด animation เคลื่อนที่ เหลือเฉพาะ fade)

### Breakpoints (mobile-first, ใช้ `min-width`)
| Token | ค่า | พฤติกรรมหลัก |
|---|---|---|
| (base) | 0-599 | คอลัมน์เดียว, sticky CTA ล่าง, bottom tab (dashboard) |
| `--bp-sm` | 600px | slot grid 4-5 คอลัมน์, ฟอร์ม 2 คอลัมน์บางส่วน |
| `--bp-md` | 768px | dialog แทน bottom sheet, ตารางแทนรายการสำหรับรายงาน |
| `--bp-lg` | 1024px | sidebar ถาวรใน dashboard, week grid, panel รายละเอียดข้างขวา |

---

## 4. Component list

### UI implementation สำหรับหลังบ้าน

หน้า `/app/*` และ auth ใช้ antd 6 โดย `src/styles/antd-theme.ts` map tokens ด้านบนเข้า `ConfigProvider`; ขนาด control ขั้นต่ำ 44px และ focus ring ใช้ `--color-focus-ring` ตามข้อกำหนด accessibility. Typography ใช้ `--font-sans` จาก `next/font`/IBM Plex Sans Thai. Locale ของ antd คือ `th_TH`.

ติดตั้ง provider เฉพาะ app และ auth layouts พร้อม `AntdRegistry` เพื่อเก็บ CSS-in-JS ใน SSR/streaming; หน้าจองสาธารณะ `/{slug}` ไม่ใช้ antd. วันที่ใน DatePicker ต้องผ่าน `src/components/admin/date/LocalDatePicker.tsx`; ค่าภายในเป็น Gregorian `LocalDate` แต่ข้อความและปี พ.ศ. ผ่าน `src/lib/time.ts` เท่านั้น รายละเอียดและข้อจำกัดอยู่ใน ADR-0008 และ `docs/handoff/antd-migration-guide.md`.

### ข้อกำหนด UI สำหรับ antd

- ทุก control มี label ที่มองเห็นได้, keyboard interaction และ focus-visible ชัดเจน; required field แสดงข้อความ “(จำเป็น)” ไม่พึ่ง asterisk อย่างเดียว
- หน้าหลังบ้านทดสอบที่ viewport 375px: ไม่มี horizontal overflow, เมนูยุบใน Drawer และมี touch target อย่างน้อย 44px
- สี/ตัวอักษร/เส้นขอบของ antd ต้องอิง tokens ใน `src/styles/antd-theme.ts`; อย่าใช้ค่า default ของ antd โดยตรง
- ข้อความ UI ใช้ `src/i18n/th.ts`; ข้อผิดพลาด Server Action แสดงผ่าน form field และ summary ที่เข้าถึงได้

ระดับ: Primitive (พื้นฐาน) / Composite (ประกอบ) / Feature (เฉพาะโดเมน) พร้อม state ที่ต้อง implement

### Primitive
| Component | State / Variant | ใช้ที่ |
|---|---|---|
| `Button` | primary, secondary, ghost, danger; default/hover/focus-visible/pressed/disabled/loading; ขนาด md(44) lg(52) | ทุกหน้า |
| `IconButton` | ต้องมี `aria-label` | แสดงรหัสผ่าน, เลื่อนวัน |
| `TextField` | label บน, helper, error, disabled, readonly; `type` email/tel/password/time/number | ฟอร์มทุกหน้า |
| `Select` (native `<select>` ก่อน) | default/error/disabled | timezone, พนักงาน |
| `Checkbox`, `Radio`, `Switch` | checked/unchecked/disabled/focus | บริการ, บทบาท, เปิด/ปิดบริการ |
| `Badge` / `StatusBadge` | confirmed, completed, no-show, cancelled, hold, expired (ไอคอน+ข้อความ) | D1, D2, P7 |
| `Skeleton` | บรรทัด, การ์ด, ปุ่ม slot | ทุก loading |
| `Spinner` | ขนาด sm/md; ใช้ในปุ่มเท่านั้น | ปุ่ม loading |
| `Icon` | ชุดเดียว (เช่น Lucide) ขนาด 20/24 | ทั่วไป |

### Composite
| Component | State / รายละเอียด | ใช้ที่ |
|---|---|---|
| `Card` / `SelectableCard` | default/selected/disabled; ทั้งใบกดได้; semantic เป็น radio | P1, P2 |
| `Stepper` | ขั้นปัจจุบัน/ผ่านแล้ว; ข้อความ "ขั้น 2 จาก 4"; `aria-current="step"` | P1-P5 |
| `Banner` / `Alert` | info, success, warning, danger; `role=alert` (เร่งด่วน) / `role=status` | ทั่วไป, P3 slot ถูกจอง |
| `Toast` | success/info; หายเองหลัง >= 6 วินาที, หยุดนับเมื่อ hover/focus, `role=status` | หลังบันทึก |
| `Dialog` / `BottomSheet` | focus trap, ปิดด้วย Esc, คืน focus ไปยังตัวเปิด, `aria-modal` | ยืนยันยกเลิก/เปลี่ยนสถานะ |
| `EmptyState` | ไอคอน + ข้อความ + 0-1 CTA | ทุกรายการ |
| `ErrorState` | ข้อความ + [ลองใหม่] | ทุกการโหลด |
| `FormField` | จับ label+input+helper+error ผ่าน `aria-describedby` | ทุกฟอร์ม |
| `DataList` / `ListRow` | แถวแตะได้ >= 56px | D1, S1, S2 |
| `Tabs` / `SegmentedControl` | วัน/สัปดาห์; arrow key ภายในกลุ่ม | D1 |
| `DateField/DateStrip` | เลื่อนแนวนอน, วันไม่มี slot = disabled+ขีดฆ่า | P3, S4 |
| `Table` (>=768px) + การ์ดซ้อน (mobile) | หัว `<th scope>` | R1, S3 |
| `BarMeter` | แท่งแนวนอน + ตัวเลข + ตารางสำรอง | R1 |
| `Countdown` | แสดงเป็นข้อความ, อัปเดต aria-live เฉพาะเกณฑ์; ระยะเวลาจาก config กลาง (`holdMinutes` / env `BOOKING_HOLD_MINUTES` ตาม `architecture.md` หัวข้อ 10.1) นับถึง `hold_expires_at` จาก server | P5, D1 (hold) |
| `AppShell` | top bar + bottom tab (mobile) / sidebar (>=1024) | หลังบ้าน |
| `SkipLink` | "ข้ามไปที่เนื้อหาหลัก" | ทุกหน้า |

### Feature (เฉพาะโดเมน)
| Component | รายละเอียด | Story |
|---|---|---|
| `ServiceCard` | ชื่อ, ระยะเวลา, ราคา, ป้ายมัดจำ | US-05 |
| `StaffPicker` | radio list + "ใครก็ได้" | US-06, US-10 |
| `SlotGrid` / `SlotButton` | toggle; states: available, selected, (disabled/ซ่อน); `aria-pressed` | US-10, US-12 |
| `TimezoneNote` | ข้อความโซนร้านที่ต้องแสดงใกล้เวลาเสมอ + เตือนต่างโซน | US-09 |
| `SlotTakenBanner` | warning + slot ใกล้เคียง | US-12 |
| `LatePaymentNotice` | warning: ชำระแล้วแต่เวลาไม่ว่าง (`refund_required`) + รหัสอ้างอิง + [เลือกเวลาใหม่]; ใช้ซ้ำใน P5 กรณี B และ P7 | US-16 |
| `BookingSummary` | บริการ/พนักงาน/เวลา/ราคา/โซน | P4-P7, D2 |
| `BookingRow` | เวลา, สถานะ, ลูกค้า, บริการ, พนักงาน | US-14 |
| `StatusActions` | ปุ่มเฉพาะ transition ที่ถูกต้อง + confirm | US-14 |
| `RefundNotice` | แถวมัดจำใน D2: `refund_required` = warning (`--status-hold`) + เหตุผล + ปุ่ม [บันทึกว่าคืนเงินแล้ว] (Owner เท่านั้น) + confirm dialog; `refunded` = ข้อความเป็นกลาง (`--status-cancelled`) + ไอคอนถูก ไม่มีปุ่ม (decisions.md รอบที่ 3) | US-16 |
| `SetupChecklist` | รายการ + ความคืบหน้า | US-05-09 |
| `WeeklyHoursEditor` | 7 แถว, เปิด/ปิด, ช่วงพักหลายช่วง | US-07 |
| `ConflictList` | รายการนัดที่ชนวันหยุด | US-08 |
| `KpiCard` | ตัวเลขใหญ่ + label + นิยามช่วยเหลือ | US-17 |
| `DateRangePicker` | preset + กำหนดเอง | US-17 |

Implementation note ถึง Dev: ถ้าใช้ headless library (Radix/React Aria) สำหรับ Dialog/Select/Tabs จะได้ keyboard + ARIA ถูกต้องมาแต่ต้น; ข้อกำหนดด้านล่างเป็นเกณฑ์ตรวจรับ ไม่ว่าจะใช้ไลบรารีใด

---

## 5. Accessibility (WCAG 2.1 AA)

### Contrast และสี
- ข้อความปกติ >= 4.5:1, ข้อความใหญ่ (>= 24px หรือ >= 18.66px ตัวหนา) >= 3:1, ขอบ/ไอคอน/focus ring ของ UI >= 3:1 (1.4.3, 1.4.11)
- ห้ามสื่อความหมายด้วยสีอย่างเดียว: สถานะนัด, slot ที่เลือก, error, วันที่ไม่มี slot ต้องมีไอคอน/ข้อความ/ลวดลายประกอบ (1.4.1)
- ข้อความ placeholder ไม่ใช้แทน label; สี placeholder ต้องผ่าน 4.5:1 ด้วย

### Keyboard และ Focus
- ทุก function ใช้แป้นพิมพ์ได้ (2.1.1) ลำดับ Tab ตรงกับลำดับภาพ ไม่มี keyboard trap (ยกเว้น dialog ที่ trap ถูกต้อง และปิดด้วย Esc)
- Focus indicator มองเห็นชัดเสมอ: `outline: 3px solid var(--color-focus-ring); outline-offset: 2px` บน `:focus-visible` ห้าม `outline: none` โดยไม่มีตัวแทน (2.4.7); sticky CTA/ bottom bar ต้องไม่บัง element ที่ถูก focus (`scroll-padding-bottom`) (2.4.11 แนวปฏิบัติ)
- Skip link ที่หัวทุกหน้า; หัวข้อ h1 เดียวต่อหน้า, ลำดับ h1>h2>h3 ไม่ข้ามระดับ
- เปลี่ยนขั้นใน wizard: ย้าย focus ไปที่ heading ของขั้นใหม่ และอัปเดต `document.title` (เช่น "เลือกวันและเวลา - ร้านสวยใจ")
- SlotGrid: ใช้ปุ่มธรรมดา (Tab ผ่านทีละปุ่ม) หรือ roving tabindex + ลูกศรถ้าจัดกลุ่ม; ต้องไม่ทำให้ต้อง Tab เกิน ~20 ครั้ง (ใช้ roving ถ้า slot มาก)
- Dialog: focus ย้ายเข้าไปในกล่อง, คืน focus กลับตัวเปิดเมื่อปิด; พื้นหลัง `inert`

### Label, Form, Error
- ทุกช่องมี `<label for>` ที่มองเห็นได้, ระบุ required ด้วยข้อความ "(จำเป็น)" นอกเหนือจาก `*` และ `aria-required`/`required`
- ใส่ `autocomplete`, `inputmode`, `type` ที่เหมาะสม (1.3.5); เบอร์โทรใช้ `type="tel"` ไม่บังคับรูปแบบตายตัวมากเกินไป (รับ +66 และ 0xx)
- error: ข้อความติดช่อง (ผูก `aria-describedby`, `aria-invalid="true"`), ระบุวิธีแก้ (3.3.1, 3.3.3); เมื่อ submit ไม่ผ่าน ย้าย focus ไปช่องผิดแรก หรือสรุป error ด้านบน (ลิงก์ไปยังแต่ละช่อง)
- ข้อมูลที่ผู้ใช้กรอกต้องไม่หายเมื่อเกิด error (3.3.4 สำหรับการทำธุรกรรม) และมีขั้นตอนยืนยันสรุปก่อนยืนยันจอง (P4)
- ป้องกันกดส่งซ้ำ: ปุ่ม `aria-disabled` + สถานะ loading ที่อ่านได้ ("กำลังจอง...")

### Screen reader / Semantics
- ใช้ HTML ความหมายก่อน ARIA: `<button>`, `<nav>`, `<main>`, `<ul>`; ตั้ง `lang="th"`
- สถานะ dynamic: loading ใช้ `aria-busy`; ผลสำเร็จ/ข้อมูลอัปเดตใช้ `role="status"`; error เร่งด่วน/slot ถูกจองใช้ `role="alert"`
- Countdown ห้ามประกาศทุกวินาที (ดู P5)
- ไอคอนตกแต่ง `aria-hidden="true"`; ไอคอนที่สื่อความหมายมี text/aria-label
- วันที่/เวลา: ใช้ `<time datetime="...">` พร้อมข้อความไทยที่อ่านออกเสียงได้ครบ (วัน เวลา โซน)
- Date strip/ปฏิทิน: วันที่ไม่ว่าง `aria-disabled` พร้อมข้อความ "ไม่มีเวลาว่าง" ที่อ่านได้

### อื่นๆ
- Target size >= 44px (2.5.5 เป็นแนวปฏิบัติที่เกินจาก AA แต่ใช้เป็นมาตรฐานโครงการเพราะผู้ใช้เป็นมือถือ)
- Reflow ที่ 320px ไม่มี scroll แนวนอน (1.4.10); รองรับ zoom ข้อความ 200% (1.4.4) และ text spacing (1.4.12) โดยไม่ตัดข้อความ
- รองรับ `prefers-reduced-motion`; ไม่มีเนื้อหากะพริบ; session timeout ของ hold (P5) ต้องบอกเวลาชัดเจนล่วงหน้า (2.2.1)
- ข้อความ error/ลิงก์ไม่เปิดเผยข้อมูลส่วนบุคคลเกินจำเป็น (อีเมลปิดบางส่วนในหน้าสาธารณะ)

### Checklist ตรวจรับก่อน release (ต่อหน้า)
1. ใช้แป้นพิมพ์ทำ flow หลักจบได้โดยไม่ใช้เมาส์
2. ซูม 200% และกว้าง 320px ไม่มีเนื้อหาหาย
3. ผ่านเครื่องมืออัตโนมัติ (axe/Lighthouse) ไม่มี critical/serious
4. ทดสอบ screen reader อย่างน้อย 1 ตัว (TalkBack/VoiceOver) กับ P3-P6
5. ตรวจ contrast ทุกคู่สีใน token ด้วยเครื่องมือ

---

## 6. Responsive และ Mobile-first

| หัวข้อ | ข้อกำหนด |
|---|---|
| ลำดับการออกแบบ | ออกแบบ/เขียน CSS ที่ 360x640 ก่อน แล้วขยายด้วย `min-width`; ทดสอบที่ 320, 360, 390, 768, 1024, 1440 |
| หน้าลูกค้า | คอลัมน์เดียว max 480px; CTA ติดล่าง (sticky) อยู่ในโซนนิ้วโป้ง และมี `padding-bottom: env(safe-area-inset-bottom)`; ไม่ใช้ hover เป็นหนทางเดียว |
| เลือกวัน/เวลา | date strip เลื่อนแนวนอนพร้อม snap; slot grid 3-4 คอลัมน์ (mobile) ถึง 5-6 (>=600); ปุ่ม >= 44px; ปุ่มสถานะ loading ไม่ทำให้ layout กระโดด (จองความสูงด้วย skeleton) |
| Dialog | mobile = bottom sheet (ลากปิดไม่จำเป็น มีปุ่มปิด); >=768 = dialog กึ่งกลาง |
| Dashboard | mobile = list + bottom tab; >=1024 = sidebar + week grid + side panel; Staff เห็นเมนูย่อ |
| ตาราง/รายงาน | mobile = การ์ดซ้อน, >=768 = ตาราง; ห้าม scroll แนวนอนในเนื้อหาหลัก |
| Input | ฟอนต์ >= 16px; `inputmode`; หลีกเลี่ยง keyboard บังช่อง (scroll into view เมื่อ focus) |
| ประสิทธิภาพ | หน้าสาธารณะโหลดเร็วบนเครือข่ายมือถือ: ไม่ใช้ไลบรารีปฏิทินหนัก, font self-host subset, JS น้อยสำหรับ P1-P6, โหลดเฉพาะ slot ของวันที่เลือก (ไม่ใช่ทั้งเดือน) |
| Orientation/Input | รองรับแนวตั้งเป็นหลัก แต่ไม่ล็อก orientation; รองรับทั้งสัมผัสและเมาส์ |
| Offline/เครือข่ายไม่ดี | ทุกการเรียก API มี loading + error + ลองใหม่; ข้อมูลฟอร์มเก็บใน state จนกว่าจะสำเร็จ |

### Naming สำหรับ Dev
- CSS variables ใช้ prefix `--color-`, `--text-`, `--space-`, `--radius-`, `--shadow-`, `--bp-` ตามตารางข้างบน (ถ้าใช้ Tailwind map เป็น theme extension ชื่อเดียวกัน)
- ไฟล์ token แนะนำ: `src/styles/tokens.css` (เป็นไฟล์โค้ดของ Dev ไม่ได้สร้างโดยเอกสารนี้)

---

## ข้อสังเกตถึง PO (เฉพาะส่วน tokens/a11y)

1. **ภาษาและ font:** ตัดสินใจแล้วว่า UI ไทยอย่างเดียว ไม่มี i18n (L-13) ผมจึงโหลดเฉพาะ subset ไทย+ละติน หากภายหลังเพิ่มภาษา ต้องปรับ typography/line-height ใหม่
2. **ระดับมาตรฐาน a11y:** ใช้ WCAG 2.1 AA เป็นเกณฑ์ตรวจรับ และตั้งเกณฑ์ target 44px ซึ่งเกิน AA ถ้า PO ไม่ต้องการข้อกำหนดที่เข้มกว่า AA แจ้งได้
3. **Branding ต่อร้าน (L-11):** ยังไม่ทำ token ต่อร้าน แต่โครงสร้าง CSS variables รองรับในอนาคต
4. **ค่านโยบาย/เวลา (ตอบแล้ว, decisions.md รอบที่ 2-3):** เป็นค่ากลางทั้งระบบจาก config; ชื่อค่าใช้ตาม `architecture.md` หัวข้อ 10.1 (`holdMinutes`, `cancelDeadlineHours`, `minNoticeMinutes`, `maxAdvanceDays`, `reminderHoursBefore`, `slotStepMinutes`); copy อ้างค่าผ่าน placeholder ดู "ค่าเวลาจาก config กลาง" ใน `screens.md` ไม่มี token หรือ component สำหรับฟอร์มตั้งค่านโยบาย
5. **สถานะที่ไม่อยู่ใน US-14 (ยังไม่ตัดสินใจ):** token สถานะ hold/expired ถูกเตรียมไว้เพื่อ US-16 แต่ยังรอ PO ยืนยันการแสดงใน D1 (ดู `screens.md` ข้อสังเกตข้อ 3)
6. **รูปแบบปี (ตอบแล้ว):** พ.ศ. ดูหัวข้อ Typography
