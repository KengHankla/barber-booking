# คู่มือย้ายหน้าไปใช้ antd

ขอบเขตคือ dashboard `/app/*` และหน้า auth เท่านั้น (ADR-0008). ห้าม import `antd`, `@ant-design/*` หรือ `dayjs` จาก `src/app/[slug]/**` และ `src/components/public/**`; ใช้ component เบาๆ ของ public booking ต่อไป

## Component เดิม → antd

| รูปแบบเดิม | ใช้แทน | แนวทาง |
|---|---|---|
| `TextField` | `Form`, `Form.Item`, `Input` | ตั้ง `label`, `name`, `required`; ใช้ `requiredMark` จาก `@/components/admin/form-kit` |
| native select/custom select | `Select` | ส่ง `options`; ระบุ `aria-label`/Form.Item label และ localized `notFoundContent` |
| ปุ่ม `<button>` / button CSS | `Button` | ใช้ `htmlType="submit"`, `type="primary"`, `loading`, `disabled`; ข้อความจาก `th` |
| custom notice / error summary | `ActionNoticeArea` | ส่ง `ActionNotice`; field errors ให้ antd Form แสดงใต้ช่อง |
| `window.confirm(...)` | `App.useApp().modal.confirm(...)` | เรียก `const { modal } = App.useApp()` ใน component; ใช้ `title`, `content`, `okText`, `cancelText` จาก `th` และทำ action หลัง `onOk` |
| CSS สี/ขนาด component ใน `ui.module.css` | `src/styles/antd-theme.ts` | ย้ายสี, typography, border, control size ไป tokens/theme; ลบ rule เฉพาะ control ที่ไม่จำเป็นหลังตรวจว่าไม่มี consumer |
| CSS layout เฉพาะหน้า | `<page>.module.css` | เก็บเฉพาะ grid, spacing, responsive/layout; ห้าม override style ภายใน antd โดยไม่จำเป็น |
| `Date`/dayjs format สำหรับวันที่ | `LocalDatePicker` และ `@/lib/time` | แสดงด้วย `formatLocalDate`, `formatInZone` ฯลฯ เท่านั้น; ห้าม `dayjs.format()` เป็นข้อความ display |

อย่าใช้ static `Modal.confirm` หรือ `message.*` เพราะข้าม theme/locale context; ใช้ context จาก `App.useApp()`.

## Form กับ Server Action

1. กำหนด `Values` และสร้าง `const [form] = Form.useForm<Values>()`; ใส่ `Form.Item name label` ให้ทุก field และกำหนด `initialValues`.
2. ใช้ `onFinish` แล้วเรียก Server Action เดิม. Dashboard action ต้องผ่าน `tenantAction()` ใน registry ตาม pattern ของหน้าเดิม; ตรวจ Zod ที่ boundary ฝั่ง server.
3. ก่อน submit ล้าง notice และ error เก่าด้วย `form.setFields(...)`; ระหว่างทำงานใช้ `useTransition` และป้องกัน submit ซ้ำ.
4. เมื่อ `ActionResult` ล้มเหลว ใช้ `toFormFailure(result.error, fieldOrder, th...errorSummary)`, เรียก `form.setFields(failure.fields)`, แสดง `ActionNoticeArea` และ focus `failure.firstField` ถ้ามี. Error ที่ไม่ผูก field แสดง `error.message`; อย่าทิ้ง field ที่ server ส่งกลับ.
5. เมื่อสำเร็จ แสดงข้อความจาก `src/i18n/th.ts` และ refresh/navigate ตาม behavior เดิม. ห้าม hard-code ข้อความ UI ใน component.

## DatePicker

ใช้ `LocalDatePicker` จาก `@/components/admin/date/LocalDatePicker` เท่านั้น และส่งค่า `LocalDate` (`YYYY-MM-DD`, Gregorian) เข้า action/schema. UI แสดงภาษาไทยและปี พ.ศ. ผ่าน `src/lib/time.ts`. ห้าม import Dayjs นอก `src/components/admin/date/**`; machine conversion `format('YYYY-MM-DD')` อยู่ได้เฉพาะ date bridge.

## CSS module ที่ควรตรวจหลังย้าย

- ลบ import `@/components/ui/ui.module.css` และ class ของ `TextField`/button ที่ถูกแทนด้วย antd เมื่อ `rg` ยืนยันว่าไม่มี consumer อื่น.
- เก็บ page modules ที่กำหนด layout, responsive grid, width และ spacing ของหน้านั้น.
- เก็บ `AppShell.module.css` สำหรับ responsive shell/navigation; `antd-admin.css` และ `antd-theme.ts` เป็นส่วนกลาง ห้ามทำสำเนา token ใน page CSS.
- อย่าลบไฟล์ CSS module ทั้งไฟล์โดยอัตโนมัติ ตรวจทุก class usage ก่อน.

## ตรวจรับหน้า

- ทดสอบ role และ permission ที่ server จริง (ซ่อนเมนูเป็น UX เท่านั้น ไม่ใช่ authorization).
- ทุก field มี visible label, error เชื่อมกับ field, keyboard ใช้ได้ และ focus ring มองเห็นได้.
- ตรวจ 375px ว่าเมนูยุบได้และไม่มี horizontal overflow.
- ตรวจข้อความไทยจาก `src/i18n/th.ts`, วันที่/เวลาโดย `src/lib/time.ts`, และ import boundaries.
