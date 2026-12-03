<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Barber Booking: rules for AI coding agents (GPT / Codex)

Answer and write reports in Thai; keep technical terms in English. Code, comments and commit-free docs follow the existing files.

## Who does what

- **Claude (PO / Dev Lead):** writes task briefs in `docs/handoff/tasks/`, reviews your work, reruns every check and makes all git commits.
- **You (DEV or QA):** do only the task in the brief you were given, then write your report to the path the brief names.

## Short commands from the owner

- **"ทำงานต่อ"** (or "next"): open `docs/handoff/README.md`, take the first row in the status table whose status is `รอ GPT`, read that brief in `docs/handoff/tasks/<ID>.md` and do it. Set that row to `GPT กำลังทำ` when you start and `รอ Claude ตรวจ` when your report is written. Do not touch other rows.
- **"ทำ <ID>"**: do that brief, same as above.
- If no row is `รอ GPT`, say so and stop.

## Hard rules

- Never run `git commit`, `git push`, `git reset`, `git checkout -- <file>`, `git stash` or switch branches. Leave changes uncommitted.
- Never print, copy or commit secrets; never edit or commit `.env`.
- Do not stop the dev server on port 3000. If you need `pnpm start`, use another port (`pnpm start -p 3100`). `pnpm build` and `next dev` share `.next`; if they clash, report it instead of deleting `.next`.
- `pnpm test:integration` truncates the dev database. Always run `pnpm seed` afterwards.
- Integration tests need PostgreSQL on `localhost:5432` (started by the owner with `docker compose up -d`; the `docker` command may not be on your PATH, so do not rely on it). If `pnpm test:integration` fails to connect (`ECONNREFUSED`), stop and report it at once; do not write the report as done with integration tests skipped.
- Read the docs before coding: `docs/architecture.md`, `docs/schema.md`, `docs/adr/`, `docs/decisions.md`, `docs/design/`, and the task in `docs/tasks.md`. Next.js 16 differs from your training data: read `node_modules/next/dist/docs/` (see the block above).
- Follow existing patterns: dashboard Server Actions go through `tenantAction()` and the action registry; Thai UI text comes from `src/i18n/th.ts`; dates and times are formatted only through `src/lib/time.ts` (Buddhist year); no parent-relative imports (ESLint enforces the boundaries).
- Stay inside the brief. Anything out of scope goes in the report under "นอกขอบเขต", not into the code.

## DEV role

- Work test-first for new behaviour; add tests for main and edge cases (unit: Vitest, integration: real Postgres).
- TypeScript strict, validate input at the boundary with Zod, handle errors explicitly.

## QA role

- Turn acceptance criteria into test cases, ordered by risk: tenant isolation, roles (Owner vs Staff 403), timezone/DST and day edges, empty and malformed input, concurrency.
- You may add or change test files only. Never change app code to make a test pass: report the bug instead (steps to reproduce / expected / actual / severity / suspected file).
- Tests must be deterministic: no real clock, no dependence on run order.

## Checking pages that need login

Do not use computer-use or a GUI browser. Start `pnpm start -p 3100` and use curl with a cookie jar (demo accounts are in README.md):

```bash
B=http://localhost:3100; J=$(mktemp)
csrf=$(curl -s -c $J $B/api/auth/csrf | sed -E 's/.*"csrfToken":"([^"]+)".*/\1/')
curl -s -o /dev/null -b $J -c $J -X POST "$B/api/auth/callback/credentials" \
  --data-urlencode "csrfToken=$csrf" --data-urlencode "email=owner@suaijai.example.com" \
  --data-urlencode "password=<demo password from README>" --data-urlencode "json=true"
curl -s -o /dev/null -w '%{http_code}\n' -b $J $B/app/suaijai
```

Check every page you changed as Owner and as Staff, and read the server output for errors. An antd sub-component (`Typography.Title`, `Form.Item`, ...) is undefined in a Server Component: use it only in files with `'use client'`.

## Before you report done

Run all of these and paste the real result line of each into the report:

```
pnpm lint
pnpm typecheck
pnpm format:check
pnpm test
pnpm test:integration
pnpm test:coverage
pnpm build
pnpm seed
```

Never claim something passes without having run it. If a command fails, say so and include the error.

## Report format (write to the path in the brief)

1. สรุปสิ่งที่ทำ
2. ไฟล์ที่สร้าง/แก้ (พร้อมเหตุผลสั้นๆ)
3. ผลคำสั่งตรวจ (บรรทัดผลจริงของแต่ละคำสั่ง)
4. วิธีที่ตรวจด้วยมือ (เช่น curl / เปิดหน้า) และผล
5. สิ่งที่ยังไม่ได้ทำหรือไม่ได้ตรวจ
6. นอกขอบเขต / ความเสี่ยง / คำถามถึง Dev Lead
