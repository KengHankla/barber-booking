# ADR-0008: ใช้ Ant Design สำหรับหลังบ้านและหน้า auth

- สถานะ: Accepted
- วันที่: 2026-11-26

## บริบท

ต้องย้ายหน้าหลังบ้านจาก component ที่เขียนเองไปใช้ชุด component ที่รองรับ form, menu, dialog และ accessibility โดยไม่เพิ่มโค้ด antd ลงในหน้าจองสาธารณะที่เน้นมือถือ และต้องคงสี ฟอนต์ และรูปแบบปี พ.ศ. ตาม design tokens/ADR-0004

## การตัดสินใจ

ใช้ `antd@6.7.2`, `@ant-design/nextjs-registry@1.3.0`, `@ant-design/cssinjs@2.1.2` และ `dayjs@1.11.23` กับ React 19.3.1 และ Next.js 16.4.6. antd ระบุ peer React/React DOM `>=18`; registry ระบุ peer antd `>=5`, Next `>=14`, React/React DOM `>=16`, cssinjs `>=1`. เวอร์ชันเหล่านี้จึงรองรับ stack ที่ล็อกใน `package.json`; ใช้ stable release ไม่ใช่ beta

ขอบเขต antd คือ `/app/*`, `/(auth)/*` และ shared dashboard components. Public `/{slug}` และ `src/components/public/**` ห้าม import antd, `@ant-design/*` หรือ dayjs. ESLint และ `tests/unit/import-boundaries.test.ts` บังคับขอบเขตนี้. `AdminProviders` อยู่ใน dashboard/auth layouts เท่านั้น ไม่ใส่ root layout; root layout ยังคงโหลด IBM Plex Sans Thai ผ่าน `next/font`

## SSR และ styles

Next.js 16 CSS-in-JS guide ระบุรูปแบบ opt-in สำหรับ App Router: style registry เก็บ CSS rules, `useServerInsertedHTML` แทรก styles ก่อนเนื้อหาที่ใช้ และ Client Component ครอบ tree ระหว่าง initial SSR. ใช้ `AntdRegistry` จาก `@ant-design/nextjs-registry` ร่วมกับ `ConfigProvider`/`App` ใน `AdminProviders`; registry รองรับ SSR/streaming เพื่อให้ HTML รอบแรกมี styles และหลีกเลี่ยง flash ของเนื้อหาไร้ style. Provider ไม่ครอบ public booking route

## Theme และ locale

`src/styles/antd-theme.ts` map plum rose, warm background, ink, border, status colors, font, line-height และ control heights จาก design tokens. Locale ใช้ `antd/locale/th_TH`. Focus ring และ required text เสริมผ่าน `antd-admin.css`. ข้อความ UI ต้องมาจาก `src/i18n/th.ts`.

## การจัดการวันที่

ใช้ antd DatePicker ได้เฉพาะ wrapper ใน `src/components/admin/date/`. `LocalDatePicker` แปลงระหว่าง Gregorian `LocalDate` และ Dayjs ของ picker; วันที่ในแผงแสดงปีพุทธศักราชและข้อความที่ผู้ใช้เห็น format ผ่าน `src/lib/time.ts`. ห้ามใช้ `dayjs.format()` เพื่อแสดงวันที่ผู้ใช้เห็น. Dayjs ใช้เฉพาะภายใน date bridge; locale antd คือ `th_TH`.

## ผลต่อ bundle

antd เพิ่ม client JavaScript ให้ dashboard/auth ซึ่งมี interactive controls; public route ไม่ได้ provider หรือ import จึงไม่ควรดึง antd เข้าสู่ public client bundle. รายงาน First Load JS จาก build ควรบันทึกตัวเลข route dashboard ไว้เป็น baseline สำหรับติดตามภายหลัง. การเทียบกับก่อนเพิ่ม antd ทำได้เมื่อมี baseline build เดิมที่บันทึกไว้

## ทางเลือกที่ไม่เลือก

- **คง component ที่เขียนเองทั้งหมด**: ต้องบำรุงรักษา form, menu, dialogs และ keyboard behavior ซ้ำในแต่ละหน้า
- **ใช้ antd ใน root layout**: ทำให้ public booking route รับ provider และเสี่ยงเพิ่ม bundle/styling ที่ไม่จำเป็น
- **ใช้ CSS default ของ antd**: ขัดกับ plum rose, IBM Plex Sans Thai และ accessibility tokens ของผลิตภัณฑ์
- **ใช้ dayjs format สำหรับ display**: ไม่ผ่านกฎรวมเรื่องปี พ.ศ., timezone และการจัดรูปแบบวันที่ใน `src/lib/time.ts`
