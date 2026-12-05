# Tabi（旅本）

以「登機證與實體行程本」為設計語言打造的協作式旅遊行程與票務中樞。涵蓋行前多人協作規劃、旅途離線查閱行程與 QR 憑證，以至回程多幣種分帳結算，全站採零月費架構並針對行動裝置（`390px`）優先最佳化。

## 核心功能

### 行程規劃與互動地圖
- **Day-by-Day 時間軸與靈感清單**：支援旅程 CRUD（縮短天數時溢出項目自動安全退回靈感清單）、7 類低飽和分類印章、靈感清單投票，以及跨日／跨區拖拉排序（DnD）。
- **目的地時區「今日視圖」**：依目的地時區鎖定當日行程，提供當地地址卡與 Google Maps 一鍵導航連結。
- **免費互動路線地圖**：整合 OpenStreetMap + Leaflet 檢視每日動線，支援三種免 API Key 座標輸入方式。

### 多人協作與權限控管（RBAC）
- **一次性防重放邀請連結**：`/invite/[token]` 僅儲存 SHA-256 雜湊並透過資料庫 Transaction 原子寫入防重放，支援有效期設定與即時撤銷。
- **細粒度角色權限**：支援 `owner`、`editor`、`viewer` 成員管理與主動退出，全站嚴格執行 Anti-IDOR 隔離（`401` / `403` / `404` / `400`）。

### 分帳結算與票務憑證庫
- **行程連動多幣種記帳**：支援自訂旅程匯率、彈性分攤成員，自動計算最少轉帳次數的結算方案。
- **結構化票務憑證庫**：嚴格隔離 `shared`（旅伴共用）與 `private`（僅建立者可見）票證，內建離線可用的全屏向量 SVG QR 碼卡。

### 分享、匯出與離線體驗（PWA）
- **唯讀公開分享與一鍵複製**：`/share/[token]` 採最小資料揭露原則（不外洩成員 Email 與私密票證），支援一鍵複製為個人新旅程。
- **行事曆與列印支援**：支援 RFC 5545 `.ics` 行事曆匯出與登機證風格列印頁（`/trips/[tripId]/print`）。
- **原生輕量 PWA 離線快取**：內建 Manifest、App Icon 與白名單 Service Worker，離線仍可瀏覽「今日視圖」與票務 QR 碼；離線快照綁定 `userId`，登出時徹底清空本地快取與 Client Router Cache。

---

## 技術棧

| 類別 | 選用技術 |
|---|---|
| **框架與語言** | Next.js (App Router)、React、TypeScript |
| **介面與樣式** | Tailwind CSS v4、shadcn/ui、純 CSS 轉頁微動效（零動畫套件） |
| **地圖** | Leaflet + OpenStreetMap（免 API Key） |
| **資料庫與 ORM** | Neon PostgreSQL（Singapore `sin1`）、Drizzle ORM（CUID2 主鍵） |
| **認證與驗證** | Better Auth（Google OAuth + Email／密碼）、Zod |
| **測試與 CI/CD** | Vitest（單元＋隔離 DB 整合測試）、Playwright（Chromium E2E）、GitHub Actions、Gitleaks、Vercel（`sin1`） |

---

## 專案架構亮點

```text
src/
├── actions/        # Next.js Server Actions（獨立驗證 Session、Zod 與 revalidatePath）
├── app/            # App Router 頁面、持久旅程外框 layout/template 與動態 API Routes
├── components/     # 登機證風格 UI 元件、DnD、地圖、QR 碼與 PWA 離線檢視器
├── db/             # Drizzle Schema（11 張業務表＋5 張 Auth 表）與連線管理
├── lib/            # 純工具函式（安全回跳、邀請憑證雜湊、分帳演算法、離線快照層、Zod）
└── services/       # 純商業邏輯層（零 next/* 依賴，便於測試與重用）
drizzle/            # 累加式 SQL Migrations（0000–0005）
tests/
├── unit/           # Vitest 單元測試
├── integration/    # Vitest 真實隔離資料庫（TEST_DATABASE_URL）整合測試
└── e2e/            # Playwright Production Build 全流程 E2E 測試
```

- **嚴格分層**：`src/services/*` 不匯入任何 `next/*` 模組；所有資料表變更皆採累加式 SQL Migration。
- **測試資料庫隔離**：整合測試與 E2E 測試強制連線至獨立的 `TEST_DATABASE_URL`（若誤指 `DATABASE_URL` 會立即 fail-fast），確保不污染開發資料庫。
- **安全防護**：全站配置 `X-Frame-Options`、`X-Content-Type-Options`、`Referrer-Policy`、`Permissions-Policy`、`X-Robots-Tag` 與 `?next=` 防開放重導向檢查；CI 內建 Gitleaks 密鑰掃描。

---

## 本地開發設定

### 環境需求
- Node.js 22+
- pnpm
- PostgreSQL 資料庫（建議使用 Neon 免費層，並準備獨立的開發庫與測試庫）

### 1. 安裝相依套件

```bash
git clone [https://github.com/Issac8955/tabi.git](https://github.com/Issac8955/tabi.git)
cd tabi
pnpm install
```

### 2. 設定環境變數

複製 `.env.example` 為 `.env.local` 並填入對應值：

```bash
cp .env.example .env.local
```

必要與常用環境變數：

| 變數名稱 | 說明 |
|---|---|
| `DATABASE_URL` | 開發環境 PostgreSQL Pooled 連線字串 |
| `DATABASE_URL_UNPOOLED` | 執行 Drizzle Migration 用的 Direct 連線字串 |
| `TEST_DATABASE_URL` | 隔離測試用 PostgreSQL 連線字串（須與 `DATABASE_URL` 不同） |
| `BETTER_AUTH_SECRET` | Better Auth 簽章密鑰 |
| `BETTER_AUTH_URL` | 應用程式基底網址（本地如 `http://localhost:3000`） |
| `GOOGLE_CLIENT_ID` | Google OAuth Client ID（選填，未設定仍可使用 Email／密碼登入） |
| `GOOGLE_CLIENT_SECRET` | Google OAuth Client Secret（選填） |

### 3. 執行 Migration 並啟動開發伺服器

```bash
pnpm db:migrate
pnpm dev
```

開啟 `http://localhost:3000` 即可開始使用。

---

## 測試與驗證指令

```bash
# 靜態檢查
pnpm lint
pnpm typecheck

# 單元與整合測試（僅連線 TEST_DATABASE_URL）
pnpm test

# 正式建置檢查（含 Migration）
pnpm vercel-build

# Playwright E2E 測試（首次執行需安裝 Chromium）
pnpm exec playwright install --with-deps chromium
pnpm test:e2e

# 以互動介面模式執行 E2E 除錯
pnpm test:e2e:ui
```

---

## 相關文件

- `SPEC.md`：產品規格、資料模型與 Milestone 1（Phase 1–4）Roadmap 紀錄
- `docs/DESIGN.md`：登機證與實體行程本設計系統規範
- `AGENTS.md`：專案架構慣例與開發紅線

## 版本紀錄

- **v1.0.0（Milestone 1）**：完成 Phase 1–4 核心功能、PWA 離線快取、Playwright E2E 與 UI 動效打磨。
