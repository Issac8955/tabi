# Tabi 產品規格與技術規範（SPEC.md）

> **Tabi（旅）** — 協作式旅遊行程與票務中樞。
> 長期可維護、100% 免費層營運（全程免綁信用卡）、跨平台相容（Windows 本機開發 + Linux CI / Vercel 部署）。

---

## 一、產品定位與營運原則

1. **核心目標**：為個人與小型旅伴群組提供極致清晰、低摩擦、適合手機隨手查閱的旅遊行程管理中心。
2. **100% 免費層營運（免綁信用卡）**：
   - 代碼託管與 CI/CD：GitHub Public Repo + GitHub Actions（Ubuntu 免費分鐘數）。
   - 應用託管：Vercel Hobby（Regions 鎖定新加坡 `sin1`）。
   - 資料庫：Neon PostgreSQL Free Tier（地區鎖定新加坡 `ap-southeast-1`），支援 Neon Vercel Integration 自動為每個 PR 建立與清理隔離 Preview DB Branch。
   - 地圖導航：Phase 1 僅使用免費 Google Maps URL Scheme 跳轉導航，不接入任何需計費或綁卡之 Maps API。
3. **地區對齊原則**：Neon（`ap-southeast-1`）與 Vercel Functions（`sin1`）統一對齊新加坡區，降低香港／台灣／東亞用戶存取延遲。

---

## 二、已鎖定技術棧與環境約定（嚴禁擅自更換）

- **Runtime & Package Manager**：
  - `.nvmrc` 鎖定 Node `22` LTS；`package.json` 明確設定 `engines` 與 `packageManager`。
  - 統一使用 `pnpm`。Windows 本機與 Linux CI/Vercel 共用同一份 `pnpm-lock.yaml`，**嚴禁引入或鎖死 Windows 專屬原生二進位依賴**；所有 npm scripts 必須跨平台相容。
- **Framework & UI**：Next.js（App Router）+ TypeScript（`strict: true`, `noUncheckedIndexedAccess: true`）+ Tailwind CSS + shadcn/ui + Lucide Icons。
- **Database & ORM**：
  - Neon PostgreSQL + Drizzle ORM（統一使用純 JS `pg` / `drizzle-orm/node-postgres`，確保 Neon TLS 與 CI 本機非 SSL PostgreSQL Container 使用完全一致的驅動層）。
  - 開發與整合測試使用 Neon 獨立 Branch（`DATABASE_URL` 與 `TEST_DATABASE_URL`，免本機 Docker）。
  - 嚴禁對正式環境與 Preview 執行 `drizzle-kit push`；一律以 `drizzle-kit generate` 產生 SQL Migration 檔入 Git 追蹤，並以 `drizzle-kit migrate` 套用。
  - GitHub Actions CI 使用 `postgres:16-alpine` Service Container 執行 Migration 與整合測試。
- **Auth**：Better Auth（整合 Drizzle）。
  - Day 1 同時支援 Google OAuth 一鍵登入 + Email/密碼註冊登入。
  - Phase 1 設定 `requireEmailVerification: false`（免接外部 SMTP）。
  - Google OAuth 只綁定 `http://localhost:3000` 及固定 Production URL；PR Preview 驗收與 CI 測試統一使用 Email/密碼登入，避免 `redirect_uri_mismatch`。
  - 於 Vercel Preview 環境（`VERCEL_ENV === "preview"`）優先以 `https://${VERCEL_URL}` 解析 `baseURL` 並納入 `trustedOrigins`，確保 Preview 登入流程停留在當前 Preview 網域。
  - Middleware / 路由守衛一律使用 Better Auth 官方 `getSessionCookie(request)`，嚴禁硬編碼 Cookie 名稱（避免 Vercel HTTPS `__Secure-` 前綴導致無限重導向）。
- **Validation & Testing**：Zod + Vitest（單元測試與真實 DB 整合測試；整合測試採串行執行 `fileParallelism: false`）。

---

## 三、資料模型與不可變業務規則（Phase 1）

1. **主鍵規範**：所有業務表與 Auth 表主鍵一律使用不可預測 `text` 主鍵（CUID2，`@paralleldrive/cuid2`），嚴禁遞增整數 ID。
2. **`trip_members`（Day 1 建立）**：
   - 欄位：`id`、`tripId`、`userId`、`role`（enum: `owner` | `editor` | `viewer`）、`createdAt`。
   - 建立旅程時必須於 DB Transaction 內自動將建立者寫入為 `owner`。
3. **`trips`**：
   - 欄位：`id`、`title`、`destination`、`startDate`（純日曆日期 `YYYY-MM-DD`）、`endDate`、`timezone`（IANA 字串，如 `Asia/Tokyo`）、`baseCurrency`（預設 `HKD`）、`createdAt`、`updatedAt`。
   - 約束：`endDate >= startDate`。
4. **`trip_days`**：
   - 獨立表，以 `dayNumber`（`1, 2, 3...`）綁定旅程，儲存 `title`（當日主題）與 `notes`。
   - 修改旅程出發日期時，既有各日行程自動隨 `dayNumber` 平移，不會因日期平移遺失歸屬。
5. **縮短旅程日數保護規則（核心安全不變量）**：
   - `itinerary_items.tripDayId` 外鍵設定為 `onDelete: "restrict"`，並於 DB 設定一致性別名檢查約束：
     `((status = 'scheduled' AND trip_day_id IS NOT NULL) OR (status = 'wishlist' AND trip_day_id IS NULL))`。
   - 當用戶編輯旅程縮短總日數導致部分 `trip_days` 移除時，**嚴禁級聯刪除該日的 `itinerary_items`**。
   - 必須於同一個 DB Transaction 內先將受影響項目的 `tripDayId` 設為 `null` 並轉為 `status = 'wishlist'`，再刪除多餘的 `trip_days`，安全保留所有行程資料於靈感清單。
   - 僅當用戶明確刪除整份旅程（UI 需設有二次確認輸入框）才於 Transaction 內執行硬刪除。
6. **`itinerary_items`**：
   - 欄位：`id`、`tripId`、`tripDayId`（nullable）、`status`（enum: `scheduled` | `wishlist`）、`category`（固定 enum: `flight` | `lodging` | `food` | `attraction` | `transit` | `shopping` | `other`）、`title`、`startTime`（nullable, `"HH:mm"`）、`endTime`（nullable, `"HH:mm"`）、`locationName`、`address`、`localAddress`（nullable）、`mapUrl`（nullable，僅允許 `http/https`）、`lat`（nullable）、`lng`（nullable）、`sortOrder`（integer）、`notes`。
   - 時間以目的地當地時間儲存（`"HH:mm"` 配 `tripDayId`），避免跨時區 UTC 換算錯位。

---

## 四、系統 API 契約（Phase 1）

- **`/api/auth/[...all]`**：Better Auth Route Handler。
- **`/api/health`**：健康檢查端點。
  - PR 1 起提供基礎 `200 { ok: true, timestamp }`；PR 2 接上 DB 後執行輕量 `SELECT 1`。
  - 查詢失敗時僅回傳 HTTP `503` 及 `{ ok: false }`，**嚴禁暴露任何內部錯誤細節**。

---

## 五、Phase 1 (MVP) 功能範圍與驗收準則（Definition of Done）

### 1. 入口與登入（`/`）
- 未登入訪問 `/` 顯示一頁俐落的「登機證入口卡＋直接登入／註冊」（無冗長行銷頁）。
- 已登入訪問 `/` 自動導向 `/trips`。
- 支援 Google OAuth 及 Email/密碼註冊與登入。

### 2. 旅程管理（`/trips`, `/trips/[tripId]/settings`）
- 建立、編輯、刪除旅程。
- 自動維護對應天數的 `trip_days`（延長補齊天數、縮短安全退回行程至靈感清單）。
- 刪除整份旅程需於 UI 輸入旅程名稱進行二次確認後方可執行硬刪除。

### 3. Day-by-Day 行程時間軸（`/trips/[tripId]`）
- 增刪改行程卡片、切換 7 種分類印章標籤。
- 手動填寫地點名稱、地址、當地語言地址（`localAddress`）與 Google Maps 連結；點擊後以免費 URL Scheme 跳轉手機 Google Maps 導航。
- Phase 1 以 `startTime` / `sortOrder` 排序，並提供 `▲ / ▼` 按鈕微調 `sortOrder`（暫不做拖拉排序）。
- 支援「靈感清單（Wishlist）」檢視，並可將項目排入指定天數或從指定天數移回靈感清單。

### 4. 手機端「今日視圖（Today View）」（`/trips/[tripId]/today`）
- 一律按 `trips.timezone`（目的地當地日期與時間）自動切換三種狀態：
  1. **出發前**：顯示「距離出發 X 日」倒數卡 ＋ Day 1 行程預覽。
  2. **旅程中**：鎖定當日行程並置頂「下一站（NEXT UP）」焦點卡。
  3. **已回程**：顯示旅程完成摘要與快速切換重溫各日行程。
- 附高對比「出示當地地址（`localAddress` / `address`）」全屏放大卡，方便向司機或店員直接出示。

---

## 六、Phase 2 推進與後續路線圖

### Phase 2 Part 1（PR #5：多人協作邀請連結與 RBAC 成員管理）
- **`trip_invitations`**：
  - 欄位：`id`（CUID2）、`tripId`、`invitedByUserId`、`role`（僅允許 `editor` | `viewer`）、`tokenHash`（SHA-256 雜湊儲存，不明文存資料庫）、`expiresAt`、`acceptedAt`、`acceptedByUserId`、`revokedAt`、`createdAt`。
  - 防重放與時效保護：僅於 `acceptedAt IS NULL AND revokedAt IS NULL AND expiresAt > now()` 時允許一次性原子接受；建立時僅回傳一次明文邀請連結 `/invite/[token]`。
- **RBAC 成員管理（`/trips/[tripId]/settings`）**：
  - 旅程 `owner` 可產生／撤銷邀請連結、調整非擁有者成員角色（`editor` / `viewer`）與移除成員；不可透過邀請或編輯賦予／降級／移除 `owner`。
  - 非擁有者成員可於設定頁主動「退出旅程」。
- **安全回跳流程**：未登入訪客點擊 `/invite/[token]` 時可導引至 `/?next=/invite/[token]` 登入後安全跳回（嚴格驗證為站內相對路徑，阻擋開放重導向）。

### Phase 2 Part 2（PR #6：靈感池投票與行程拖拉排序，`feat/pr-6-voting-dnd`）
- **`itinerary_item_votes`**：
  - 欄位：`id`（CUID2）、`tripId`（FK `trips.id` cascade）、`itemId`（FK `itinerary_items.id` cascade）、`userId`（FK `user.id` cascade）、`createdAt`。
  - 約束：`(item_id, user_id)` 唯一索引，確保每位旅程成員對同一靈感項目最多一票；僅允許對 `status = 'wishlist'` 的項目投票（對已排程項目投票回傳 `400`）。
  - 投票權限：所有旅程成員（`owner` / `editor` / `viewer`）皆可於靈感清單切換投票（`viewer` 仍嚴禁任何新增／修改／排序／刪除行程操作），並支援依票數或手動順序檢視靈感清單。
- **拖拉排序與跨日移動（Drag & Drop）**：
  - 僅限 `owner` 與 `editor` 操作；支援同日內拖拉排序、跨天拖拉移動，以及行程時間軸與靈感清單之間雙向拖拉切換，並保留 `▲ / ▼` 無障礙調整按鈕。
  - 所有拖拉／移動一律於單一 Drizzle Transaction 內原子性更新目標 `status`、`tripDayId` 及來源與目標容器之連續 `sortOrder`（`0..N-1`），並保留項目既有投票紀錄。

### Phase 2 Part 3（PR #7：免費 OpenStreetMap + Leaflet 每日行程路線地圖，`feat/pr-7-route-map`）
- **座標持久化與成對驗證**：
  - 直接沿用 `itinerary_items.lat` 與 `itinerary_items.lng`（無需新增資料庫 Migration），維持嚴格有限數值與範圍校驗（緯度 `-90..90`、經度 `-180..180`），且經緯度必須**同時填寫或同時留空**（不可僅填單邊座標）。
- **三種免 API Key 座標輸入方式（`ItineraryItemDialog`）**：
  - 手動輸入緯度（`lat`）／經度（`lng`）或清除座標。
  - 從 Google Maps / OpenStreetMap 網址一鍵擷取座標（支援 `!3d`/`!4d`、`@lat,lng`、`q`/`query`/`ll`/`center`/`destination`、OSM `#map` 及 `mlat`/`mlon`；嚴格驗證 `http://` / `https://` 協定，短網址不作外部請求）。
  - 內嵌免費 OpenStreetMap + Leaflet 互動點擊定位小地圖。
- **每日路線地圖視圖（`/trips/[tripId]`）**：
  - 於旅程工作區頂部提供「行程列表／路線地圖」切換；支援「全部天數」與單日（`DAY 01..NN`）篩選。
  - 依 `sortOrder` 順序繪製編號標記（單日顯示 `1..N`、全旅程顯示 `D1·1`）與每日獨立配色之路線連線，並以 Haversine 公式計算各站段距與當日直線總距離。
  - 點擊標記或清單項目顯示焦點資訊卡（含 `CategoryStamp`、座標、段距、Google Maps 導航、出示當地地址放大卡與快速編輯），並於側欄列出「尚未設定座標的已排程項目」供擁有者／編輯者一鍵補釘座標。
  - 嚴格使用免費 OpenStreetMap 圖磚並附完整署名，零外部付費或需申請 Key 之地理編碼 API。

---

## 七、Phase 3 推進（票務憑證與分帳結算）

### Phase 3 Part 1（PR #8：行程連動多幣種記帳與分帳結算，`feat/pr-8-expenses-split`）
- **核心資料表（純 Neon PostgreSQL，無需外部 API Key）**：
  - **`trip_exchange_rates`**：儲存旅程外幣對 `trips.base_currency` 之匯率快照（`rateToBaseMicros`，`10^6` 微率整數儲存，`(trip_id, currency)` 唯一索引）。
  - **`trip_expenses`**：支援可選綁定 `itinerary_items.id`（`onDelete: "set null"`）、`paidByUserId`、`createdByUserId`、`category`（7 類分類印章）、`expenseDate`、`currency`、`amountMinor`（整數最小貨幣單位）、`exchangeRateMicros`、`baseAmountMinor`、`splitMode`（`equal` | `custom`）及 `notes`。
  - **`trip_expense_splits`**：每筆支出對各參與者之原始幣種分擔 `shareMinor` 與基準幣種分擔 `baseShareMinor`（`(expense_id, user_id)` 唯一索引）；以 `BigInt` 乘除與 Hamilton 最大餘數法保證各分擔總和嚴格等於總金額，零浮點誤差。
- **最少轉帳次數結算（Minimum-Transfer Settlement）**：
  - 依 `trips.baseCurrency` 彙整每位成員（含已退出但有歷史帳務之成員）之已付、應付與淨額，並以精準配對與貪婪配對演算法算出最少筆數結算建議，附一鍵複製繁體中文結算文字。
- **RBAC 與基準貨幣防呆**：
  - `owner` 與 `editor` 可新增、編輯、刪除支出及維護旅程匯率快照；`viewer` 僅可唯讀檢視（寫入回傳 `403`）；非成員或跨行程資源一律回傳 `404`。
  - 當旅程已有記帳紀錄時，禁止直接修改 `trips.baseCurrency`（回傳 `400`）。
- **專屬頁面（`/trips/[tripId]/expenses`）**：
  - 延續登機證票券帳本風格，提供支出分類篩選、新增／編輯支出 Modal（連動行程項目、多幣種自動帶入匯率快照、均分／自訂金額即時校驗）、成員收支總覽與最少轉帳建議。

### Phase 3 Part 2（PR #9：結構化票務憑證庫與全屏出示 QR 碼卡，`feat/pr-9-ticket-vault`）
- **零外部 API Key 結構化憑證庫（`trip_tickets`）**：
  - `ticket_type` enum（`flight` | `train` | `lodging` | `attraction` | `insurance` | `other`）與 `ticket_visibility` enum（`shared` | `private`）。
  - 欄位涵蓋：可選綁定 `itinerary_items.id`（`onDelete: "set null"`）、`createdByUserId`、標題、供應商／航空公司、訂位代號（`bookingReference` / PNR）、持有人、日期與 `HH:mm` 時間、座位／月台／航廈明細、嚴格限制 `http://` / `https://` 之外部憑證連結（`voucherUrl`）、純前端向量 QR 碼內容（`qrPayload`）及備註。
- **隱私與 RBAC 權限邊界**：
  - `shared` 憑證由全體旅程成員共享；`owner` 與 `editor` 可新增／編輯／刪除，`viewer` 僅可唯讀檢視與出示。
  - `private` 憑證僅建立者本人（`created_by_user_id === userId`）可見與操作，其他成員（含 `owner`）於查詢與異動時一律不可見（回傳 `404`）；非建立者不得將他人 `shared` 憑證轉為 `private`（回傳 `403`）。
- **專屬頁面（`/trips/[tripId]/tickets`）與全屏報到／QR 卡**：
  - 延續登機證票券風格，提供分類與私人篩選、一鍵複製 PNR、純白高對比全屏「出示票證／QR 碼」視圖（使用向量 `<svg>` QR 碼，免 `dangerouslySetInnerHTML`）。

---

## 八、Phase 4 推進（公開範本、匯出與離線體驗）

### Phase 4 Part 1（PR #10：唯讀公開行程分享與一鍵範本複製，`feat/pr-10-public-share-clone`）
- **`trip_public_shares`**：
  - 欄位：`id`（CUID2）、`tripId`（FK `trips.id` cascade）、`createdByUserId`（FK `user.id` cascade）、`tokenHash`（SHA-256 雜湊儲存，不明文存資料庫）、`revokedAt`、`cloneCount`（非負整數統計複製次數）、`createdAt`、`updatedAt`。
  - 單一啟用連結約束：透過 partial unique index 確保每個旅程最多僅有一個啟用中（`revoked_at IS NULL`）之分享連結；建立或重置連結時原子性撤銷舊連結並僅回傳一次明文 `/share/[token]`。
- **嚴格最小資料揭露原則**：
  - `/share/[token]` 與 `GET /api/share/[token]` 僅公開：`trip`（`title`、`destination`、`dayCount`、`timezone`、`baseCurrency`）、`days`（`dayNumber`、`title`）與 `scheduled` 行程（`category`、`title`、`startTime`、`endTime`、`locationName`、`address`、`localAddress`、安全 `http/https` `mapUrl`、`lat`、`lng`、`sortOrder`）。
  - 嚴格隱藏內部 ID（`trip.id`/`day.id`/`item.id`）、原旅程出發／回程日期、任何備註（`notes`）、靈感清單、投票數、成員名單／Email、記帳分帳與票證憑證。
- **權限與一鍵範本複製**：
  - 僅旅程 `owner` 可啟用、重置或停用公開分享連結（`editor` / `viewer` 回傳 `403`，非成員回傳 `404`）。
  - 任何已登入旅人可於 `/share/[token]`（或 `POST /api/share/[token]/clone`）自訂新出發日期與名稱一鍵複製為自己的全新旅程，並於單一 Drizzle Transaction 內原子建立 `trips`、`trip_members`（`owner`）、`trip_days`（不含備註）與已排程 `itinerary_items`（不含備註）並遞增 `cloneCount`。
- **防索引與防洩漏標頭**：
  - 對 `/share/:path*` 及 `GET /api/share/[token]` 套用 `X-Robots-Tag: noindex, nofollow` 與 `Referrer-Policy: no-referrer`，並於 `robots.ts` 禁止檢索 `/share`。

### Phase 4 Part 2（PR #11：`.ics` 行事曆匯出與登機證列印版，`feat/pr-11-ics-export-print`）
- **RFC 5545 `.ics` 行事曆匯出（純 TypeScript 實作，無需外部套件／DB Migration）**：
  - 僅匯出 `scheduled` 行程項目（排除靈感清單、記帳與票證）。
  - 具 `startTime` 之項目輸出為目的地時區時段事件（`DTSTART;TZID=...` / `DTEND;TZID=...`）；未填 `endTime` 或 `endTime <= startTime` 時預設 +60 分鐘（支援跨午夜進位至隔日）。
  - 未填 `startTime` 之「彈性」項目輸出為當日全天事件（`DTSTART;VALUE=DATE:...` 與次日排他 `DTEND;VALUE=DATE:...`）。
  - 嚴格防止 CRLF 注入與 75-octet 多位元組 UTF-8 斷行亂碼，並以 `buildSafeIcsContentDisposition` 清除 `Content-Disposition` 檔名中之 CRLF、路徑穿越與公式開頭字元（`=`, `+`, `-`, `@`）。
- **成員匯出、列印版與公開範本 `.ics` 邊界**：
  - `GET /api/trips/[tripId]/export/ics` 與 `/trips/[tripId]/print`：需登入且為該旅程成員（`owner` / `editor` / `viewer`，非成員回傳 `404`、未登入回傳 `401`／跳轉登入），`/trips/[tripId]/print` 採登機證實體行程表 `@media print` 排版（含當地地址與備註）。
  - `GET /api/share/[token]/ics?startDate=YYYY-MM-DD`：支援未登入訪客匯出公開範本，預設以目的地今日為起始日（絕不洩漏原旅程擁有者出發日期、內部 ID 或任何備註），且套用 `X-Robots-Tag: noindex, nofollow`、`Referrer-Policy: no-referrer` 與 `Cache-Control: no-store`。

### Phase 4 Part 3（PR #12：輕量原生 PWA 離線快取、登出清快取與 Production 收尾加固，`feat/pr-12-pwa-offline-hardening`）
- **原生 PWA Manifest、圖示與 Service Worker（零外部 PWA 套件）**：
  - `src/app/manifest.ts` 定義 Tabi 品牌名稱、登機證色票（`theme_color: "#181715"`、`background_color: "#F7F5F0"`）、`display: "standalone"`、`start_url: "/trips"` 與 192／512 圖示；搭配 `src/app/icon.tsx`、`src/app/apple-icon.tsx` 與靜態 `public/favicon.ico`。
  - `public/sw.js` 嚴格白名單：僅快取同源 `GET` 靜態資源與 `/offline` 頁；一律跳過非 `GET`、跨網域請求、`/api/*`（含 `/api/auth/*`、`/api/health`）、`/invite/*` 與 `/sw.js`；支援 `CLEAR_TABI_CACHES` 指令清空所有 `tabi-*` Cache Storage。
  - `next.config.ts` 為 `/sw.js` 設定 `Cache-Control: no-cache, no-store, must-revalidate` 與 `Content-Type: application/javascript; charset=utf-8`，並為 `/invite/:path*` 加上 `Referrer-Policy: no-referrer`。
- **使用者隔離離線快照與登出清場（`src/lib/offline-cache.ts`）**：
  - 瀏覽器端 IndexedDB（含 `localStorage` 降級）以 `userId` 嚴格隔離儲存唯讀旅程、行程、當地地址與票務 QR 碼快照；偵測帳號切換時先行清空舊帳號快照；嚴禁存放 Session Token 或 Auth Cookie。
  - 提供 `/offline` 離線檢視頁（唯讀今日視圖、當地地址卡與全屏向量 QR 碼）；離線狀態明確顯示同步時間並停用寫入／排序／投票操作。
  - 登出或遇 `401` 時執行 `clearClientOfflineState()` 清空 IndexedDB/`localStorage`、刪除 `tabi-*` Cache Storage 並通知 Service Worker，再以 `window.location.assign("/")` 硬重載清空 Client Router Cache。
- **Production 上線收尾修復**：
  - `src/middleware.ts` 與 `trips/*` 頁面統一保留安全 `?next=` 回跳路徑（經 `resolveSafeNextPath` 防開放重導向）。
  - 補齊 `src/app/global-error.tsx`、`/trips/loading.tsx` 與 `/trips/[tripId]/loading.tsx` 載入骨架，並將 `postcss` 安全修補版（`>=8.5.23`）鎖入 `pnpm-workspace.yaml`。

### Phase 4 Part 4（PR #13：Playwright E2E 全流程自動化測試與 CI 整合，`feat/pr-13-playwright-e2e`）
- **瀏覽器自動化與測試庫嚴格隔離（Chromium + Production Build）**：
  - `playwright.config.ts` 與 `scripts/run-e2e.mjs` 採單工（`workers: 1`）對 `pnpm exec next start -p 3100` 正式打包產物執行測試。
  - 強制於啟動前驗證 `TEST_DATABASE_URL` 存在且不得與 `DATABASE_URL`／`DATABASE_URL_UNPOOLED` 相同，並在子進程明確將 `DATABASE_URL` 指派為 `TEST_DATABASE_URL`。
  - 測試全程採 Email／密碼登入（關閉 Google OAuth），OpenStreetMap 圖磚請求以本地 `1×1` PNG 攔截，零外部網路依賴。
- **8 大核心 E2E 規格（`tests/e2e/*.spec.ts`）**：
  - `auth-redirect.spec.ts`、`trip-itinerary-dnd.spec.ts`、`map-view.spec.ts`、`expenses-settlement.spec.ts`、`tickets-qr-rbac.spec.ts`、`collab-invite-rbac.spec.ts`、`share-export-print.spec.ts`、`pwa-offline-mobile.spec.ts`。
- **本地執行指令**：
  - 初次安裝瀏覽器：`pnpm exec playwright install chromium`
  - 執行 E2E（需先 `pnpm build`）：`pnpm test:e2e`（或 UI 模式 `pnpm test:e2e:ui`）
- **GitHub Actions CI 整合**：`.github/workflows/ci.yml` 新增獨立 `Playwright E2E` job，於失敗時自動上傳 `playwright-report/`（保留 7 天）。

### Phase 1–4 交付狀態總結與刻意不納入項目
- **已完成收官**：Tabi Phase 1–4 既定路線圖（PR #1–#13）已全面完成並納入 CI 自動化驗證。
- **刻意不納入／後續可選項目**：
  - Resend 邀請寄信
  - 免費免卡物件儲存 PDF／圖片憑證附件上傳
  - 免費層 LLM API 解析預訂確認信
