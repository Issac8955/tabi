# Tabi — Milestone 3 Specification (`v2.0.0` → `v3.0.0`)

> **文件定位**：本文件為 Tabi（旅本）Milestone 3（v3.0）的**單一事實來源（Single Source of Truth）**規格書，鎖定範圍邊界、永久 Non-Goals、架構決策紀錄（ADR Q1–Q9）、跨 PR 共用契約、Drizzle Migration 編號保留表與 PR #1–#8 執行路線圖。後續所有實作 PR 均須嚴格遵守本文件規範。

---

## 一、Milestone 3（v3.0）定位與六大主軸

- **核心定位**：延續 **100% 零綁卡、純結構化資料（Neon PostgreSQL + Vercel + 瀏覽器原生 API）** 的零月費架構，將 Tabi 從行前協作與行程票務中樞，升級為涵蓋**行前準備、行中現場實戰（含飛航離線寫入）、行後回顧與跨旅程數碼護照**的完整旅遊協作平台。
- **六大功能主軸**：
  1. **當日行程與現場工具（On-Trip View）**
     - 家鄉／目的地雙時鐘、下一站倒數計時、到達蓋章（`ARRIVED`）與實際抵達時間紀錄。
     - 景點隨手筆記（嚴格區分團隊共用與本人私人筆記）。
     - 行程延誤批次順延（時間鎖定跳過與重疊防呆）、GPS 距離排序（就近／Plan B 備案）與純本機臨時位置標記（泊車位／Coin Locker）。
     - `.scanner-safe` 入境申報速查卡、當地地圖導航切換（Google Maps / Apple Maps / OpenStreetMap）。
  2. **公數現金袋與匯率帳本（Cash Kitty & FX）**
     - 團隊公數現金池（單幣種公數袋、指定保管人、存入／扣帳流水與餘額追蹤）。
     - 個人分批唱錢加權平均匯率庫（獨立記錄多筆換匯成本並自動換算加權平均匯率）。
     - 匯率與退稅速算機、常用分帳組合模板（一鍵套用常用分攤人與比例）、支出分類佔比與每日預算統計圖表。
  3. **團友協作與推播通知（Group Collab & Push）**
     - 單項行程留言串（支援 `@成員` 提及與通知觸發）。
     - 多選一方案投票（支援投票截止後直接一鍵排入行程時間軸）。
     - 行前待辦負責人指派、截止日管理與出發準備總進度條。
     - 單日行程快照備份與一鍵還原。
     - 站內通知中心 ＋ 原生 VAPID Web Push 推播（含夜間靜音設定）。
  4. **飛航離線模式（Offline Sync）**
     - IndexedDB 按 `userId` 嚴格分區之離線寫入佇列（支援 5 項指定既有旅程操作）。
     - 登機前一鍵離線預載自有 API JSON 快照（蓋上 `OFFLINE READY` 印章）。
     - 前景自動重放與手動重試、待同步與 `409`／`403` 衝突調解抽屜（含草稿複製與安全放棄）、登出全清機制。
  5. **個人常備匣與旅遊護照（Vault & Passport）**
     - 個人常客會員號（航空／酒店）、旅遊保單號與護照到期提醒（應用層 AES-256-GCM 加密儲存）。
     - 跨旅程打包範本庫（可於個人常備庫維護多套範本並一鍵匯入新旅程）。
     - 旅程歸檔唯讀鎖定（`archivedAt` 保護歷史行程與帳目不被誤改）。
     - 跨旅程數碼護照（累計出遊天數、估算飛行公里數、SVG 城市印章牆、足跡地圖）。
  6. **票根回顧與資料匯出（Recap & Export）**
     - 多版型登機證／票根回顧圖純前端 SVG／Canvas PNG 匯出（橫卡、IG Story 9:16 豎圖、清數紀念卡、年度出遊總結）。
     - KML／GeoJSON 標準地圖軌跡與地點匯出。
     - 進階舊旅程藍圖複製（選擇性複製天數結構、地點與共用準備結構）。

---

## 二、永久 Non-Goals（不納入 M3 及所有未來 Milestone）

以下三項功能已永久封存為專案 Non-Goals。**任何後續 PR（包含 PR #1–#8 及未來所有版本）均嚴禁引入相關套件依賴、資料表欄位、環境變數或介面佔位元件**：

1. **AI 確認信解析**：不接入任何付費或免費層 LLM API，不提供 BYOK（Bring Your Own Key）API Key 管理或自動解析信件功能。
2. **憑證／收據附件上傳與離線附件快取**：不引入 Cloudflare R2、AWS S3、Vercel Blob 或任何物件儲存服務，不儲存使用者上傳的 PDF 或圖片檔案。
3. **Resend 電郵通知**：不引入 Resend 或任何需獨立網域／付費額度的外部電郵發送服務；通知系統嚴格限於「站內通知中心 ＋ 免費瀏覽器原生 VAPID Web Push」。

---

## 三、架構決策紀錄（ADR / Q1–Q9 定案）

### ADR-1（個人常備匣加密）
- **加密演算法與實作**：使用 Node.js 內建純 `node:crypto` 實作應用層 **AES-256-GCM** 加密，密文格式嚴格鎖定為 `v1:<ivHex>:<authTagHex>:<cipherHex>`。
- **金鑰來源與 Fail-Closed 原則**：自環境變數讀取 `VAULT_ENCRYPTION_KEY`（32 bytes，支援 64 位十六進位字串或 32-byte Base64）；**嚴格遵守 Fail-Closed 原則**——缺少金鑰、長度不符或驗證標籤失敗時一律直接拋出錯誤並拒絕讀寫，**嚴禁靜默降級為明文儲存或讀取**。
- **介面顯示規範**：前端清單預設以遮罩顯示（如 `•••• •••• 1234`），僅於使用者主動點擊展開／複製時按需回傳並呈現明文，嚴禁於公開分享頁或旅程備份中出現。

### ADR-2（旅程歸檔與公開分享頁）
- 旅程擁有者設定歸檔（`archivedAt` 非空）後，該旅程進入唯讀鎖定狀態（攔截所有寫入操作並回傳 `403`）。
- 既有已建立且未撤銷／未過期的公開分享連結 `/share/[token]` **維持「唯讀紀念頁」繼續可瀏覽**（並可選擇性提供歸檔提示標示），不因旅程歸檔而自動失效。

### ADR-3（延誤順延遇鎖定項目）
- 執行當日時間軸「延誤順延」批次調整時，**必須於單一 Database Transaction 內原子完成**，並對旅程／項目版本進行檢核。
- 若當日存在標記為「時間鎖定（`isTimeLocked`）」的項目（例如已訂班次、餐廳訂位），演算法**跳過鎖定項目保持其原時間不動，並繼續順延其後的非鎖定項目**。
- 若順延後與鎖定項目產生時間區間重疊，於預覽彈窗與時間軸畫面明確顯示紅色時間重疊警告。
- 當順延時間觸及當日 `23:59` 時**立即截停並提示使用者調整**，嚴禁自動跨日或回繞至隔日。

### ADR-4（臨時位置錨點儲存）
- 行中現場使用的臨時位置錨點（如機場泊車位、車站 Coin Locker 編號／位置備忘）**純儲存於本機瀏覽器 `localStorage`**，鍵名必須按 `userId` 分區隔離，**不寫入 Neon PostgreSQL 資料庫**。
- 登出時須經由統一登出清理鏈一併清除該使用者的本機臨時位置紀錄。

### ADR-5（外幣分批唱錢成本庫）
- 採**個人各自維護模式**（嚴格以 `userId` 執行 Anti-IDOR 隔離，他人與同團 `owner` 均回傳 `404` 不可讀取或修改）。
- 個人唱錢批次與計算出的加權平均匯率，**僅用於個人視角折算參考與新增記帳時的單筆匯率快速帶入**，不影響其他團友計算、不覆寫旅程鎖定匯率，亦**絕不追溯修改既有的歷史支出快照**。

### ADR-6（單日行程快照還原）
- 單日行程快照（`trip_day_snapshots`）採每旅程每日上限保留最近 **3 份**排程快照（超出時依 FIFO 自動汰除最舊紀錄）。
- 執行單日快照還原時，若當前畫面中存在「未包含於目標快照內的新建行程項目」，**必須自動移入該日的 Plan B 抽屜保留（設為 `isPlanB = true`）**，絕不粗暴刪除，確保該項目既有關聯的分帳紀錄、隨手筆記與到達打卡印章不會遺失。

### ADR-7（Web Push 夜間靜音時區）
- 夜間靜音時段（預設 `23:00`–`07:00`，可由用戶於偏好設定調整）**以用戶個人設定時區／裝置當前時區為準**，而非旅程目的地時區。
- 於夜間靜音時段觸發通知時，系統**仍須將紀錄寫入資料庫站內未讀通知**，僅略過發送外部 Web Push 推播。
- Vercel Serverless 環境統一透過 Next.js `after()` 於回應送出後背景執行 VAPID 推播發送；當推播端點回傳 HTTP `404` 或 `410 Gone` 時，自動將該筆失效訂閱紀錄自資料庫刪除。

### ADR-8（飛航離線寫入邊界與 OSM 限制）
- 飛航離線寫入佇列嚴格限縮於以下 **5 項對既有已快取旅程的操作**：
  1. 新增一般記帳（`expense.create`）
  2. 新增公數現金袋扣帳（`kitty.spend`）
  3. 打包清單／購物清單項目打勾切換（`packing.toggle` / `shopping.toggle`）
  4. 景點到達蓋章打卡（`item.arrive`）
  5. 新增隨手筆記（`note.create`）
- **明確禁止**：離線新建旅程、離線編輯或刪除未同步的草稿、離線修改成員權限或分享設定。
- **同步與冪等機制**：採前景自動／手動重放（不依賴 iOS Safari 不支援的 Background Sync API），搭配後端 `offline_mutations` 表 `(userId, clientMutationId)` 唯一約束確保重試冪等防重；登機前「一鍵離線預載」僅預載 Tabi 自家 API JSON 資料，**嚴禁批次抓取 OpenStreetMap 圖磚瓦片以免觸發官方 `403` 封鎖**。

### ADR-9（旅遊護照統計口徑）
- 跨旅程數碼護照的預設統計口徑**僅納入「已結束（`endDate < 今日`）或已歸檔（`archivedAt IS NOT NULL`）」的旅程**，並於介面提供「包含規劃中／進行中旅程」的切換開關供使用者即時預覽。
- 累計飛行公里數透過內建精簡靜態 IATA 機場座標字典搭配 Haversine 球面距離公式估算，**零外部地理編碼 API 依賴**。

---

## 四、不可打破的工程紅線與跨 PR 共用契約

### 1. 分層與測試紀律
- **純商業邏輯層**：`src/services/*` 嚴禁 `import` 任何 `next/*` 模組（包含 `next/headers`、`next/cache`、`next/navigation`、`next/server`）；所有 Request 上下文、時區或背景執行回呼由 Route Handler／Server Action 注入。
- **累加式 Drizzle Migration**：嚴禁修改既有 `drizzle/0000`–`0012`（`0000`–`0011` 為 M1/M2 已套用檔案，`0012` 保留不啟用並維持凍結）；M3 嚴格依編號保留表累加 `0013`–`0019`。
- **測試資料庫隔離與 CI 零外網**：所有 Vitest DB 整合測試與 Playwright E2E 必須嚴格連線至 `TEST_DATABASE_URL`（誤指 `DATABASE_URL` 立即 fail-fast），測試結束必須呼叫 `pool.end()`；Playwright 與 Vitest 全程 Mock／攔截外部 HTTP（OSM、Open-Meteo、Frankfurter、Google Maps、VAPID Push 端點）；全倉須通過 `gitleaks` 密鑰掃描。

### 2. HTTP 狀態碼契約
| 狀態碼 | 適用情境 |
| :---: | :--- |
| `401` | 未登入或 Session 無效 |
| `404` | 非該旅程成員、跨旅程資源，或存取他人私有／個人專屬資源（Anti-IDOR 防列舉） |
| `403` | 成員角色權限不足（如 `viewer` 寫入），或嘗試寫入已歸檔旅程（`archivedAt` 非空） |
| `400` | Zod 輸入參數驗證失敗或不合法狀態轉換 |
| `409` | 樂觀鎖版本衝突（`version` 不符）或冪等狀態衝突（如重複轉帳／重複離線請求衝突） |
| `429` | 觸發純 Neon 輕量固定視窗限流 |

### 3. 統一歸檔寫入守衛契約
- **PR #1** 必須於 `src/services/permissions.ts` 的 `requireTripRole`（或共用旅程寫入守衛）擴充選項 `{ allowArchived?: boolean }`，預設值為 `false`；當旅程 `archivedAt` 非空且 `allowArchived !== true` 時一律拋出 `FORBIDDEN`（HTTP `403`）。
- **PR #2–PR #6** 所有新增或修改寫入類 Service（包含時間軸調整、隨手筆記、公數現金袋、留言、投票、待辦、快照還原、離線同步重放 API）**必須強制經過此歸檔守衛**，確保已歸檔旅程全面唯讀（僅擁有者解除歸檔與刪除旅程等明確豁免操作可傳入 `allowArchived: true`）。

### 4. 統一登出清理鏈（Logout Cleanup Chain）
所有本機敏感快取與裝置訂閱必須掛載至統一的登出清理流程（`src/lib/offline-cache.ts`／`src/lib/sign-out.ts`）：
1. **v2.0（既有基線）**：清空全部瀏覽器 Cache Storage（`caches.keys()`）、註銷 Service Worker、清除 `tabi:offline:*` `localStorage` 與 `tabi-offline-v1` IndexedDB（保留純裝置外觀偏好 `tabi:theme`）。
2. **PR #2 新增掛載**：依 `userId` 清除該使用者於 `localStorage` 儲存的所有臨時位置錨點（泊車位／Coin Locker）。
3. **PR #5 新增掛載**：呼叫瀏覽器 `pushSubscription.unsubscribe()` 並向後端刪除該裝置對應的 Neon Web Push 訂閱紀錄。
4. **PR #6 新增掛載**：刪除該使用者的離線寫入與預載 IndexedDB 資料庫 `tabi-offline-${userId}`。

### 5. 公開分享頁（`/share/[token]`）與旅程 JSON 備份隔離黑名單
- **公開分享頁（`/share/[token]`）嚴禁回傳或揭露**：
  - `user_vault_items`（個人常備匣項目）
  - `packing_templates` / `packing_template_items`（跨旅程個人打包範本）
  - 個人唱錢批次匯率成本庫
  - 私人隨手筆記
  - 行程留言串（含 `@提及` 內容）
  - 多選一方案投票詳情與選票名單
  - 待辦負責人與個人截止日細節
  - `is_personal: true` 純個人帳目、私人票證與個人打包／購物項
- **擁有者（`owner`）旅程 JSON 備份嚴禁包含**：
  - `user_vault_items`（跨旅程個人高敏憑證匣）
  - `packing_templates` / `packing_template_items`
  - 其他團員的私人隨手筆記、個人唱錢成本、私人票證、個人打包／購物項目與純個人記帳

### 6. 新增環境變數登記表
| 導入 PR | 變數名稱 | 格式與用途說明 | 部署與 CI 規範 |
| :---: | :--- | :--- | :--- |
| **PR #1** | `VAULT_ENCRYPTION_KEY` | 32-byte 加密金鑰（64 字元 hex 或 32-byte Base64），供 `node:crypto` AES-256-GCM 加解密 `user_vault_items` | Production 於 Vercel 設定；`.env.example` 僅填格式說明，CI 使用專用測試假值且必須通過 Gitleaks |
| **PR #5** | `VAPID_PUBLIC_KEY` | Web Push VAPID 公鑰（URL-safe Base64），供前端訂閱 PushManager | Production 於 Vercel 設定；測試全程 Mock |
| **PR #5** | `VAPID_PRIVATE_KEY` | Web Push VAPID 私鑰，供伺服器端簽署推送請求 | Production 於 Vercel 設定（嚴禁暴露給前端或入庫） |
| **PR #5** | `VAPID_SUBJECT` | VAPID 聯絡識別 URI（如 `mailto:ops@example.com`） | Production 於 Vercel 設定；`.env.example` 僅放虛構範例 |

---

## 五、Drizzle Migration 編號保留表

> **凍結紅線**：`drizzle/0000`–`0011` 為 M1／M2 已封板檔案（`0012` 經 M2 PR #9 健檢確認無需新增而保留跳過），任何 PR 嚴禁修改或刪除既有檔案。M3 各 PR 嚴格依下表鎖定編號：

| Migration 編號 | 所屬 PR | 預期涵蓋資料表與欄位變更 |
| :---: | :---: | :--- |
| **`0013`** | **PR #1** | `trips.archived_at`、`user_vault_items`、`packing_templates`、`packing_template_items` |
| **`0014`** | **PR #2** | `trips.timezone` 規範確認／延伸設定、行程項目時間鎖定（`is_time_locked`）與到達時間（`arrived_at`）、景點隨手筆記表 |
| **`0015`** | **PR #3** | 公數現金袋與流水表、個人唱錢批次表、分帳組合模板表 |
| **無** | **PR #3.5** | 純前端手機版行程導覽升級（吸頂日期索引列、頂層分段切換與全覽摺疊），無新增資料表或欄位 |
| **`0016`** | **PR #4** | 行程留言與提及表、投票與選項／選票表、待辦負責人與截止日、`trip_day_snapshots` |
| **`0017`** | **PR #4.5** | `trip_transit_legs`（點對點交通銜接、雙語站牌、備用下一班班次與 `(tripId, fromItemId, toItemId)` 唯一約束） |
| **`0018`** | **PR #5** | 站內通知表、Web Push 訂閱表、通知與靜音偏好欄位 |
| **`0019`** | **PR #6** | `offline_mutations`（`user_id` ＋ `client_mutation_id` 唯一約束冪等防重表） |
| **無** | **PR #7** | 純唯讀統計查詢、SVG／Canvas 匯出與 KML／GeoJSON／藍圖複製，不新增資料表 |
| **無** | **PR #8** | M3 全流程測試、390px 壓測與文件收尾（視查詢健檢需求僅可補純索引，原則無新增） |

---

## 六、PR #1 – PR #8 路線圖與進度檢核表

| PR | 代號與標題 | 核心交付物 | Migration | 狀態 |
| :---: | :--- | :--- | :---: | :---: |
| **PR #1** | `feat/m3-pr-1-vault-templates-archive`｜個人常備匣、打包範本庫與旅程歸檔鎖定 | `user_vault_items`（AES-256-GCM Fail-Closed）、護照／保單到期警示、跨旅程打包範本庫、`trips.archivedAt` 唯讀鎖定與共用歸檔寫入守衛（`allowArchived`） | `0013` | 已完成 |
| **PR #2** | `feat/m3-pr-2-ontrip-ops-tools`｜當日行程升級與現場工具 | 雙時鐘、下一站倒數、`ARRIVED` 到達蓋章、共用／私人隨手筆記、單日延誤順延（跳過鎖定項＋重疊警告＋`23:59` 截停）、GPS 距離排序、本機臨時位置標記、`.scanner-safe` 入境速查卡、地圖導航切換 | `0014` | 已完成 |
| **PR #3** | `feat/m3-pr-3-cash-kitty-fx`｜公數現金袋、分批唱錢匯率與支出統計 | 團隊公數現金袋與流水、個人分批唱錢加權平均匯率庫（嚴格 Anti-IDOR）、匯率與退稅速算機、常用分帳組合模板、支出分類與每日預算圖表 | `0015` | 已完成 |
| **PR #3.5** | `feat/m3-pr3.5-mobile-itinerary-nav`｜手機版行程導覽升級 | 頂層 `[行程時間軸]`／`[靈感池 · N]` 分段切換、吸頂手帳日期索引列（含今日自動對焦）、URL Query 狀態記憶與降級、全覽單日摺疊摘要卡與「全部收合／展開」、`Cmd+K` 跨視圖跳轉相容 | 無 | 已完成 |
| **PR #4** | `feat/m3-pr4-collab-polls-snapshots`｜行程留言、多選一投票、任務指派與單日快照 | 單項留言串與 `@成員` 提及、多選一方案投票與排入行程、待辦負責人與截止日＋準備進度、單日行程快照（上限 3 份 FIFO，新增項移入 Plan B） | `0016` | 已完成 |
| **PR #4.5** | `feat/m3-pr4.5-transit-assistant`｜點對點交通銜接與轉乘助手（方案 A） | `trip_transit_legs` 結構化銜接與備用班次、天氣感知推薦與 `1.35×` 緩衝倍率、轉乘緩衝防呆警示章、`isTimeLocked` 升級警示、即時查車網頁深連（Naver Map Web / Google Maps Transit / Yahoo! 乘換案內）、`.scanner-safe` 雙語站牌卡、原子「改搭下一班」連動 PR #2 ADR-3 順延 | `0017` | 已完成 |
| **PR #5** | `feat/m3-pr-5-notifications-web-push`｜站內通知中心與原生 Web Push（VAPID） | 站內通知中心與未讀計數、VAPID Web Push 訂閱管理、個人／裝置時區夜間靜音、`after()` 背景發送與 `404`/`410` 清理、登出解除訂閱 | `0018` | 待開發 |
| **PR #6** | `feat/m3-pr-6-flight-offline-sync`｜飛航離線寫入佇列與登機前預載 | 按 `userId` 分區之 IndexedDB 寫入佇列（限 5 項操作）、登機前一鍵預載（`OFFLINE READY`、禁抓 OSM 瓦片）、前景重放、`offline_mutations` 冪等、衝突調解抽屜、登出全清 | `0019` | 待開發 |
| **PR #7** | `feat/m3-pr-7-passport-recap-export`｜旅遊護照、票根回顧圖匯出與 KML／GeoJSON | 跨旅程數碼護照（累計天數、靜態 IATA 飛行公里數、SVG 城市印章牆、足跡地圖）、純前端多版型票根回顧 PNG 匯出（含 IG Story 9:16 與 `navigator.share`）、KML／GeoJSON 與藍圖複製 | 無 | 待開發 |
| **PR #8** | `feat/m3-pr-8-v3-hardening-e2e`｜v3.0 整合測試、390px 壓測與文件收尾 | 全套 M3 單元／整合／Playwright E2E 回歸（100% Mock 外部 API 與推播）、查詢效能健檢、390px 壓測、`README.md` 與 `v3.0.0` 封板 | 無 | 待開發 |

### 進度追蹤檢核清單
- [x] **PR #1**：個人常備匣、打包範本庫與旅程歸檔鎖定（Migration `0013`）
- [x] **PR #2**：當日行程升級與現場工具（順延、定位標記、入境卡與導航）（Migration `0014`）
- [x] **PR #3**：公數現金袋、分批唱錢匯率與支出統計（Migration `0015`）
- [x] **PR #3.5**：手機版行程導覽升級（吸頂日期索引列、靈感池獨立切換與全覽每日摺疊）（無 Migration）
- [x] **PR #4**：行程留言、多選一投票、任務指派與單日快照（Migration `0016`）
- [x] **PR #4.5**：點對點交通銜接與轉乘助手 — 方案 A（Migration `0017`）
- [ ] **PR #5**：站內通知中心與原生 Web Push（VAPID）（Migration `0018`）
- [ ] **PR #6**：飛航離線寫入佇列與登機前預載（Migration `0019`）
- [ ] **PR #7**：旅遊護照、票根回顧圖匯出與 KML／GeoJSON（無 Migration）
- [ ] **PR #8**：v3.0 整合測試、390px 壓測與文件收尾（無 Migration）
