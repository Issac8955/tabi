# Tabi 工程協作與開發護欄（AGENTS.md）

本文件規範所有工程師與 AI 代理在本專案中的架構邊界、資安紅線、資料庫紀律與 Git/PR 工作流。任何變更均須嚴格遵守。

---

## 一、已鎖定技術棧與跨平台紅線

1. **禁止擅自更換技術棧**：
   - Node `22` LTS（`.nvmrc`）+ `pnpm`（`package.json` 已鎖定 `packageManager`）。
   - Next.js（App Router）+ TypeScript（`strict: true`）+ Tailwind CSS + shadcn/ui + Lucide Icons。
   - Neon PostgreSQL + Drizzle ORM（`pg` / `drizzle-orm/node-postgres`）+ Better Auth + Zod + Vitest。
2. **嚴禁 Windows 專屬依賴與非跨平台腳本**：
   - 本機為 Windows，GitHub Actions CI 與 Vercel 為 Linux。
   - 嚴禁引入或鎖死 Windows 專屬原生二進位依賴（避免 `pnpm-lock.yaml` 導致 Linux build 失敗）。
   - `package.json` scripts 嚴禁使用 `rm -rf`、`VAR=value cmd`、`&&` bash 特有語法或平台專屬指令；一律使用跨平台 Node 腳本或純 CLI 參數。
3. **已鎖定交付範圍與刻意不納入項目**：
   - Phase 1（PR #1–#4）、Phase 2（PR #5–#7）、Phase 3（PR #8–#9）及 Phase 4（PR #10 公開行程分享與範本複製、PR #11 `.ics` 匯出與列印版、PR #12 原生 PWA 離線快取與收尾加固、PR #13 Playwright E2E 全流程自動化測試與 CI 整合）已全面收官。
   - **刻意不納入／後續可選項目**：Resend 寄信、物件儲存附件上傳、免費層 LLM API 解析預訂確認信。嚴禁擅自引入額外外部付費依賴。

---

## 二、後端分層架構規範

### 1. 純商業邏輯層（`src/services/*`）
- 所有 Drizzle 查詢、Database Transaction 與核心業務邏輯一律封裝於 `src/services/*` 的純 TypeScript 函式。
- **嚴禁**在 `src/services/*` 中匯入 `next/headers`、`next/cache`（如 `revalidatePath`）、`next/navigation`（如 `redirect`）或讀取 HTTP Request/Cookie，確保 Vitest 可直接針對真實測試資料庫執行整合測試。

### 2. 統一權限守衛（防 IDOR）
- 從 Day 1 建立共用守衛函式 `requireTripRole(userId, tripId, allowedRoles)`（位於 `src/services/permissions.ts`）。
- **所有**旅程與行程的讀取、建立、修改、排序、刪除操作（包含單筆 `tripDayId` / `itemId` 操作）一律經由 `requireTripRole` 驗證歸屬與角色：
  - 使用者非該旅程成員（或旅程不存在）：一律拋出 `NOT_FOUND`（避免透過錯誤碼差異探測他人旅程 ID）。
  - 使用者為成員但角色不在 `allowedRoles`（例如 `viewer` 嘗試寫入）：拋出 `FORBIDDEN`。

### 3. Server Actions 統一契約（`src/actions/*`）
- 頁面 CRUD 操作使用 Next.js Server Actions，負責：
  1. 透過 Better Auth 取得 Server Session（未登入回 `UNAUTHORIZED`）。
  2. 以 Zod Schema 驗證輸入參數（失敗回 `VALIDATION_ERROR`）。
  3. 呼叫 `src/services/*` 執行業務邏輯。
  4. 呼叫 `revalidatePath(...)` 更新受影響路由快取。
- **嚴禁**向前端直接 `throw` 未處理錯誤或洩漏原始資料庫錯誤訊息；一律回傳統一契約 `ActionResult<T>`：
  ```ts
  export type ActionErrorCode =
    | "UNAUTHORIZED"
    | "FORBIDDEN"
    | "NOT_FOUND"
    | "VALIDATION_ERROR"
    | "INTERNAL_ERROR";

  export type ActionResult<T> =
    | { ok: true; data: T }
    | { ok: false; code: ActionErrorCode; message: string };
  ```

### 4. Route Handlers（`src/app/api/*`）
- 皆須標註 `export const dynamic = "force-dynamic"`，經 Better Auth Session 與 Zod／`requireTripRole` 嚴格驗證，並統一使用 `apiError` / `apiErrorResponse` 回傳錯誤（嚴禁洩漏內部例外細節），目前涵蓋：
  - Better Auth：`/api/auth/[...all]`
  - 健康檢查：`/api/health`（錯誤時只回 `503` 及 `{ ok: false }`）
  - 旅程、行程、投票、協作邀請與成員：`/api/trips/*`、`/api/invitations/*`
  - 多幣種記帳分帳與票務憑證：`/api/trips/[tripId]/expenses*`、`/api/trips/[tripId]/exchange-rates`、`/api/trips/[tripId]/tickets*`
  - 公開範本分享與 `.ics` 匯出：`/api/share/*`、`/api/trips/[tripId]/export/ics`

---

## 三、資料庫與測試鐵律

1. **連線池與環境差異（`src/db/index.ts`）**：
   - 必須使用 `globalThis` 快取 `pg.Pool` 單例，防止 Next.js 開發模式 HMR 熱重載耗盡 Neon 連線數。
   - 妥善區分 Neon TLS 連線（URL 含 `sslmode=require` 或遠端主機）與 CI 本機無 SSL PostgreSQL Service Container（`localhost` / `127.0.0.1` 且無 `sslmode=require`）。
2. **Schema 與 Migration 紀律**：
   - 嚴禁對正式環境或 Vercel Preview 執行 `drizzle-kit push`。
   - 任何 Schema 變更一律執行 `pnpm db:generate` 產生 SQL 檔案納入 Git，並透過 `pnpm db:migrate` 套用。
   - `itinerary_items.tripDayId` 必須維持 `onDelete: "restrict"`，與 DB `CHECK` 一致性約束共同防止級聯刪除或孤兒狀態。
   - 縮短旅程日數時必須於 Transaction 內將多出天數的 `itinerary_items` 設為 `tripDayId = null` 與 `status = 'wishlist'`，再刪除多餘 `trip_days`。
3. **Vitest 與 Playwright 整合／E2E 測試防撞車**：
   - `vitest.config.ts` 必須維持 `fileParallelism: false`（串行執行測試檔案），避免多份整合測試同時對 `TEST_DATABASE_URL` 執行 `TRUNCATE` 產生競爭條件。
   - `playwright.config.ts` 必須維持 `workers: 1`、`fullyParallel: false`，並針對 Production Build（`pnpm exec next start`）執行。
   - 所有測試與 E2E 輔助工具必須設有 Fail-Fast 防呆檢查：拒絕在未設定 `TEST_DATABASE_URL` 或指向 `DATABASE_URL`／正式環境連線的情況下啟動或清空資料表，且結束時必須呼叫 `pool.end()` 釋放連線池。

---

## 四、Better Auth 路由守衛與環境規範

1. **路由守衛（`src/middleware.ts`）**：
   - 必須使用 Better Auth 官方 `getSessionCookie(request)` 檢查 Session Cookie 存在性。
   - **嚴禁硬編碼 Cookie 名稱**（如 `"better-auth.session_token"`），以免在 Vercel HTTPS 環境因 `__Secure-` 前綴造成驗證失效或無限重導向。
   - Middleware 只作輕量導流；真正的 Session 有效性與權限驗證一律於 Server Component / Server Action 執行。
2. **Preview 環境 URL 與 Trusted Origins（`src/lib/auth.ts`）**：
   - 當 `VERCEL_ENV === "preview"` 且存在 `VERCEL_URL` 時，優先以 `https://${VERCEL_URL}` 解析 `baseURL` 並自動納入 `trustedOrigins`，確保 Preview 環境使用 Email/密碼驗收時不會跳轉至 Production 網域。
   - 開啟 Better Auth Database-backed Rate Limiting；Phase 1 設定 `requireEmailVerification: false`。

---

## 五、Public Repo 資安底線

1. **密鑰零外洩**：
   - `.gitignore` 鎖死 `.env` 與 `.env.*`，僅放行 `!.env.example`（只含假值與說明）。
   - `.gitleaks.toml` 僅允許 `.env.example` 與 `.github/workflows/ci.yml` 的測試假值，其餘全倉嚴格掃描。
   - 測試與 Seed 資料一律使用虛構假資料（如 `traveler@example.com`），禁止出現真實帳號、憑證或個人私密資訊。
2. **輸入與連結消毒**：
   - 所有外部輸入皆須經 Zod 驗證。
   - 使用者填寫的 `mapUrl` 等外部連結，前端渲染與後端驗證皆須強制限制為 `http://` 或 `https://` 協議，禁止 `javascript:` 或 `data:` URI。
3. **HTTP 安全標頭**：
   - `next.config.ts` 必須配置 `X-Frame-Options: DENY`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: strict-origin-when-cross-origin`、`Permissions-Policy`，對 `/trips/:path*`、`/invite/:path*` 與 `/api/:path*` 加上 `X-Robots-Tag: noindex, nofollow`（配合 `robots.ts`），對 `/share/:path*` 與 `/invite/:path*` 加上 `Referrer-Policy: no-referrer`（`/share/:path*` 亦含 `X-Robots-Tag: noindex, nofollow`），並為 `/sw.js` 設定 `Cache-Control: no-cache, no-store, must-revalidate` 與 `Content-Type: application/javascript; charset=utf-8`。

---

## 六、Git、Branch 與 PR 工作流

1. **嚴禁直接 push 至 `main`**（Bootstrap 初始 commit 除外）。
2. 每個任務一律從最新 `main` 切出獨立 feature branch（如 `feat/pr-2-db-auth`）。
3. Commit 前本機必過以下檢查：
   - `pnpm lint`
   - `pnpm typecheck`
   - `pnpm test`
   - `pnpm build`（或 `pnpm vercel-build`）
   - `pnpm test:e2e`（首次需先執行 `pnpm exec playwright install chromium`）
4. 以 `gh pr create` 建立 Pull Request，內容附上改動摘要與驗證結果。
5. **嚴禁自動執行 `gh pr merge`**：所有 PR 必須等待 GitHub Actions CI 全綠、Vercel Preview 部署完成並由人類手動驗收後，才於 GitHub 手動合併。
