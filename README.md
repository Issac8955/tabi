# Tabi（旅本）`v2.0.0`

以「登機證與實體行程本」為設計語言打造的協作式旅遊行程與票務中樞。涵蓋行前多人協作規劃、夜間航班護眼閱讀、落雪天氣與交通銜接、離線行程與條碼憑證查閱，以至購物代購與回程多幣種分帳結算，全站採零月費架構並針對行動裝置（`390px`）優先最佳化。

## 核心功能（v2.0.0 全貌）

### 雙主題紙感設計與現場實戰操作
- **雙主題紙感引擎**：支援「日間紙感（Daylight Boarding Pass）」與「夜間航班（Night Flight）」護眼深色模式，提供 `system`／`light`／`dark` 純裝置端三段切換與 SSR 防閃白（Anti-FOUC）。
- **`.scanner-safe` 白底防呆區**：全屏多格式條碼卡、問路／的士全屏放大卡與 `@media print` 列印頁強制維持純白高對比黑字，不受深色模式反轉影響。
- **行程進階排程與 Plan B**：支援跨日住宿／過夜航班橫幅、預訂狀態印章（未訂／已預約／候補／已取消）、單日複製與整日對調（保留跨日橫幅不動），以及每日 Plan B 備案抽屜與一鍵原子互換。
- **交通銜接與快速匯入**：支援 8 種交通模式（班次、月台、車程、車費）、行程時間重疊與相鄰距離計算、Google Maps 分享短網址安全解析（白名單＋防 SSRF）與純文字條列批次匯入。

### 落雪天氣、全旅程互動地圖與導航
- **Open-Meteo 落雪天氣與歷史參考**：依當日首站或旅程中心座標自動查詢降雪量、積雪深度、體感溫度、陣風與日出日落（16 日外自動顯示去年同期參考），暴雪／強風自動觸發 Plan B 警示徽章。
- **全旅程分日路線地圖**：整合 OpenStreetMap（`strict-origin`）與 Leaflet，支援 7 色分日路線圖層切換、常駐地標圖釘（酒店／車站／便利店／集合點），以及深色模式純 CSS 圖磚調暗濾鏡。
- **目的地時區「今日視圖」與 `Cmd+K` 搜尋**：依目的地時區鎖定當日「下一站」、當地地址卡與導航；支援 `Cmd+K`（及手機端頂部搜尋鈕）即時檢索本旅程行程、票證、打包、購物、分帳、地標與緊急資訊。

### 票證庫 v2、緊急小卡與打包清單
- **結構化航空／酒店憑證與多格式條碼**：內建航空（航廈、登機門、座位、行李額度、PNR）與住宿（入住退房時間、自助入住密碼）專用卡，純前端向量渲染 QR、Code 128、Aztec、PDF417 條碼，並支援純瀏覽器本地掃碼／截圖解碼（零上傳）。
- **緊急資訊小卡與常用連結匣**：整合保險單號、24 小時熱線、當地醫療／報警／駐外電話（支援安全 `tel:` 撥號）、飲食過敏備註與常用外部連結。
- **個人與共用打包清單**：嚴格隔離個人裝備（同團 `owner` 亦不可見）與團隊共用裝備／行前待辦，支援跨旅程複製打包結構（自動剔除他人私有項）。

### 多幣種雙軌分帳與購物代購追蹤
- **雙軌財務與三層匯率引擎**：團體結算嚴格**分幣種各自結算**並支援部分銷帳追蹤；預算儀表板採「單筆覆寫 → 旅程鎖匯 → Frankfurter 參考價」三層匯率換算至基準幣。支援等額、比例、實付金額、稅金服務費與多人墊付，CSV 匯出內建防公式注入跳脫。
- **購物與代購清單**：支援個人／團隊採購、店舖、代購對象、預算／實買與 Tax-Free 標記；代購項目一鍵轉入分帳預設為純個人帳，並以 DB 交易＋唯一約束防重複轉入（`409`）。

### 多人協作安全、分享與 PWA 離線快照
- **細粒度樂觀鎖與異動日誌**：編輯衝突回傳 `409` 並保留表單草稿供檢視或覆蓋；「近期異動」抽屜僅記錄團隊共用操作，嚴格過濾他人私人資料。
- **同行者分享與 JSON 備份**：`/share/[token]` 支援標準版與「同行者大字精簡模式」、存取密碼（變更密碼立即失效舊 Cookie）、到期時間、一鍵複製為新旅程，以及純 Neon 輕量限流；擁有者可匯出完整 JSON 備份。
- **PWA `tabi-cache-v2.0.0` 離線邊界與安全登出**：離線檢視頁 `/offline` 涵蓋「行程時間軸與跨日橫幅、問路全屏卡、緊急小卡、多格式條碼票證、個人／共用打包清單、分帳摘要」6 大模組；天氣、即時匯率、異動日誌與 Maps 短網址解析於斷網時優雅降級。登出時徹底清空 Cache Storage（`caches.keys()`）、IndexedDB 與離線 localStorage 並重設 Service Worker。
- **自訂列印與「我的旅程」分區**：`/trips/[tripId]/print` 支援自訂列印區塊開關（私密票證與純個人帳預設強制 OFF）；`/trips` 支援進行中／即將出發／已歸檔分區與年份／關鍵字篩選。

---

## 技術棧

| 類別 | 選用技術 |
|---|---|
| **框架與語言** | Next.js 15 (App Router)、React 19、TypeScript (`strict: true`) |
| **介面與樣式** | Tailwind CSS v4、shadcn/ui、Lucide Icons、純 CSS 轉頁微動效 |
| **地圖與條碼** | Leaflet + OpenStreetMap、`qrcode`、`bwip-js`、`@zxing/browser` |
| **資料庫與 ORM** | Neon PostgreSQL（Singapore `sin1`）、Drizzle ORM（CUID2 主鍵） |
| **認證與驗證** | Better Auth（Google OAuth + Email／密碼）、Zod |
| **外部公開資料** | Open-Meteo（天氣／歷史參考）、Frankfurter（參考匯率），全數免 Key 且具快取與降級 |
| **測試與 CI/CD** | Vitest（單元＋隔離 DB 整合測試）、Playwright（Chromium E2E）、GitHub Actions、Gitleaks、Vercel（`sin1`） |

---

## 專案架構與工程紅線

```text
src/
├── actions/        # Next.js Server Actions（獨立驗證 Session、Zod 與 revalidatePath）
├── app/            # App Router 頁面、持久旅程外框 layout/template 與動態 API Routes
├── components/     # 雙主題登機證 UI、DnD、地圖、向量條碼、雙軌分帳與 PWA 離線檢視器
├── db/             # Drizzle Schema 與連線池管理（globalThis 單例）
├── hooks/          # React Client Hooks（含 useOnlineStatus）
├── lib/            # 純工具函式（安全回跳、分帳、匯率、天氣、離線快照層、Zod）
└── services/       # 純商業邏輯層（零 next/* 依賴，便於測試與重用）
drizzle/            # 累加式 SQL Migrations（0000–0011）
tests/
├── unit/           # Vitest 單元測試
├── integration/    # Vitest 真實隔離資料庫（TEST_DATABASE_URL）整合測試
└── e2e/            # Playwright Production Build 全流程 E2E 測試（100% Mock 外部 HTTP）
```

- **純商業邏輯層**：`src/services/*` 嚴禁匯入任何 `next/*` 模組；所有資料表變更皆採累加式 SQL Migration（`drizzle/0000`–`0011`）。
- **測試資料庫隔離與零外網 CI**：整合測試與 Playwright E2E 強制連線至獨立的 `TEST_DATABASE_URL`（誤指 `DATABASE_URL` 立即 fail-fast），且結束必呼叫 `pool.end()`；全套測試 100% Mock／攔截外部 HTTP（Open-Meteo、Frankfurter、OSM 圖磚、Google Maps Redirect）。
- **安全防護**：全站配置 `X-Frame-Options`、`X-Content-Type-Options`、`Referrer-Policy`、`Permissions-Policy`、`X-Robots-Tag`、防 SSRF 網域白名單與私有 IP 封鎖、`?next=` 防開放重導向檢查；CI 內建 Gitleaks 密鑰掃描。

---

## 本地開發設定

### 環境需求
- Node.js 22+（`.nvmrc`）
- pnpm
- PostgreSQL 資料庫（建議使用 Neon 免費層，並準備獨立的開發庫與測試庫）

### 1. 安裝相依套件

```bash
git clone https://github.com/Issac8955/tabi.git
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

# 套用測試庫 Migration
pnpm db:migrate:test

# 單元與隔離 DB 整合測試（僅連線 TEST_DATABASE_URL）
pnpm test

# 正式建置檢查（含 Migration 腳本或純建置）
pnpm build
pnpm vercel-build

# Playwright E2E 測試（首次執行需安裝 Chromium）
pnpm exec playwright install --with-deps chromium
pnpm test:e2e

# 以互動介面模式執行 E2E 除錯
pnpm test:e2e:ui
```

---

## 相關文件

- [SPEC.md](./SPEC.md)：Milestone 1 產品規格與資料模型基礎
- [docs/MILESTONE_2_PLAN.md](./docs/MILESTONE_2_PLAN.md)：Milestone 2（PR #1–#9）規劃與已鎖定核心決策
- [docs/DESIGN.md](./docs/DESIGN.md)：v2 雙主題登機證與實體行程本設計系統規範
- [AGENTS.md](./AGENTS.md)：專案架構慣例與開發紅線
- [CHANGELOG.md](./CHANGELOG.md)：版本變更紀錄

## 版本紀錄

- **v2.0.0（Milestone 2）**：完成 PR #1–#9 全數交付（夜間航班模式、排程與 Plan B、落雪天氣／交通銜接／分日地圖、多格式條碼／緊急卡／打包清單、三層匯率與分幣種結算、購物與代購追蹤、樂觀鎖／異動日誌／同行者密碼分享、旅程全域搜尋與自訂列印、Neon 查詢效能健檢與 PWA `tabi-cache-v2.0.0` 全流程 E2E 封板）。
- **v1.0.0（Milestone 1）**：完成 Phase 1–4 核心功能、PWA 離線快取、Playwright E2E 與 UI 動效打磨。
