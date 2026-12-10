# Tabi — Milestone 2 Plan (`v1.0.0` → `v2.0.0`)

> **定位**：從功能完整的協作系統，進化為真正帶出國實戰順手、零新增付費雲端服務、零綁卡計費風險的高可靠旅遊行程與票務中樞。
> **範圍基準**：方案 B（均衡實戰版），拆分為 **9 個獨立 PR**，Drizzle Migration 由 `0006` 嚴格累加至 `0011`（PR #9 經查詢效能健檢確認現有索引已足夠，最終保持零新增 `0012`）。
> **執行狀態**：PR #1 至 PR #9 已全數完成並整備 `v2.0.0` 釋出。

---

## 1. 不可打破的工程紅線

1. **零新增付費服務／零綁卡風險**：延續 Next.js + Neon (sin1) + Vercel (sin1) 免費層架構；外部 API 僅限免 Key 公開服務（Open-Meteo、Frankfurter），必須具備後端快取與失敗靜默降級。
2. **純商業邏輯層**：`src/services/*` 嚴禁 import 任何 `next/*` 模組；快取、Cookie 或 Request 上下文由上層注入。
3. **累加式 Drizzle Migration**：嚴禁修改既有 `drizzle/0000`–`0005`；M2 僅累加 `0006`–`0011`（PR #9 經健檢確認既有索引覆蓋完整，不新增 `0012`）。
4. **一致 Anti-IDOR 狀態碼契約**：
   - `401` 未登入
   - `404` 非行程成員或跨行程資源（防列舉）
   - `403` 角色權限不足
   - `400` 輸入驗證失敗
   - `409` 樂觀鎖版本衝突或冪等防重衝突
   - `429` 觸發輕量限流
5. **私有資料絕對隔離**：個人打包項目（`scope: personal`）、純個人記帳（`is_personal: true`）、私人票證（`private`）僅限本人讀寫；同團 `owner` 亦不可讀取、匯出或於異動日誌中看見他人私有紀錄。
6. **測試隔離與 CI 零真外部請求**：所有 DB 整合測試嚴格使用 `TEST_DATABASE_URL` 並於結束時呼叫 `pool.end()`；Vitest 與 Playwright CI 必須 Mock／攔截所有外部 HTTP（Open-Meteo、Frankfurter、OSM 圖磚、Google Maps Redirect），絕不於 CI 打真實外部服務。
7. **設計系統與 390px 手機優先**：全面遵守 `docs/DESIGN.md`（v2 雙主題紙感系統），所有介面必須於 390px 寬度單手操作無溢出。

---

## 2. 9 個 PR 路線圖與檢查點（全數完成）

| PR | 分支名稱 | 主軸範圍 | Migration | 狀態 |
| :---: | :--- | :--- | :---: | :---: |
| **PR #1** | `feat/m2-pr-1-night-flight-theme` | 夜間航班護眼深色模式、`docs/DESIGN.md` v2、防閃白三段切換、掃描白底防呆區、OSM 深色濾鏡 | 無 | 已完成（設計地基） |
| **PR #2** | `feat/m2-pr-2-itinerary-ops-planb` | 問路／的士全屏卡、狀態印章、Plan B 抽屜互換、單日複製／整日對調、跨日住宿與過夜航班橫幅 | `0006` | 已完成 |
| **PR #3** | `feat/m2-pr-3-weather-transit-map` | Open-Meteo 落雪天氣與歷史參考、交通銜接卡、距離與重疊防呆、Maps 短網址／批次匯入、全旅程分日地圖與常駐地標 | `0007` | 已完成 |
| **PR #4** | `feat/m2-pr-4-tickets-emergency-packing` | 航空／酒店專用卡、多格式條碼＋本地掃碼解碼、緊急小卡、常用連結匣、個人／共用打包清單、即時更新 PWA 離線快取 | `0008` | 已完成（v1.3 檢查點） |
| **PR #5** | `feat/m2-pr-5-fx-splits-settlement` | 分幣種結算與銷帳追蹤、三層匯率與主幣種預算儀表板、進階分攤（比例／實付／含稅／多墊付）、純個人帳、CSV／列印匯出 | `0009` | 已完成 |
| **PR #6** | `feat/m2-pr-6-shopping-tracker` | 購物與代購清單（店舖、預算／實買、退稅標記）、冪等一鍵轉入分帳 | `0010` | 已完成（v1.6 檢查點） |
| **PR #7** | `feat/m2-pr-7-collab-safety-share` | 細粒度樂觀鎖（`409`）、旅程異動日誌、分享頁大字同行者模式＋密碼／期限、JSON 備份、純 Neon 輕量限流 | `0011` | 已完成 |
| **PR #8** | `feat/m2-pr-8-search-print-dashboard` | 旅程內全域快速搜尋（`Cmd+K`＋手機入口）、列印版自訂開關、「我的旅程」分區與年份篩選 | 無 | 已完成 |
| **PR #9** | `feat/m2-pr-9-m2-hardening-e2e` | Neon 查詢健檢與 N+1 消除、PWA `tabi-cache-v2.0.0` 離線邊界與登出全清、M2 Playwright E2E 補完、文件同步與 `v2.0.0` 封板 | 無（既有索引充足） | 已完成（v2.0.0 正式封板） |

---

## 3. 各 PR 已鎖定核心決策（不可擅自更改）

### PR #1｜夜間航班深色模式
- **偏好儲存**：純裝置端（Cookie `tabi_theme` ＋ `localStorage` 同步），不寫入 DB；支援 `system`／`light`／`dark` 三段切換，SSR 階段防閃白（Anti-FOUC）且零 Hydration 警告。`/share/[token]` 跟隨訪客自身裝置偏好。
- **OSM 地圖深色適配**：沿用現有 OpenStreetMap 圖磚與 `strict-origin` Referrer Policy，僅對 `.leaflet-tile-pane` 套用純 CSS 降亮調暗濾鏡，絕不反轉圖釘、路線與 Popup 顏色。
- **高對比白底防呆區（Scanner-Safe Surface）**：全屏 QR／條碼卡、問路全屏卡及 `@media print` 強制維持純白底高對比黑字，不受深色模式反轉。

### PR #2｜排程核心與問路卡（`drizzle/0006`）
- **跨日與整日對調**：整日對調與單日複製僅操作單日項目，跨日住宿／過夜航班橫幅維持原日期不動。
- **Plan B 邊界**：Plan B 項目不計入地圖連線、不觸發時間重疊警告；與主時間軸互換時，被換下之原項目自動落入 Plan B 池保留。
- **問路卡 Fallback**：若舊項目未填 `local_name`／`local_address`，自動回退顯示原有標題＋地址／座標；強制白底黑字高對比呈現。

### PR #3｜落雪天氣、交通與地圖（`drizzle/0007`）
- **每日天氣座標**：每日優先取該日首個有座標主行程點（無則 fallback `trips.center_lat/lng`），後端按約 10km 精度四捨五入座標＋日期快取；涵蓋降雪量、積雪深度、體感溫度、最大陣風、日出日落及出發 16 日前去年同期歷史參考。
- **交通銜接模型**：沿用 `itinerary_items` 並累加 `transit_meta` JSONB，完整兼容 DnD 與對調。
- **短網址防 SSRF**：僅允許 Google Maps 網域白名單，限制重導向跳數與 Timeout，並於 DNS 解析後封鎖內網／私有 IP；遇 Google Consent 阻擋時優雅退回提示手動貼上座標。

### PR #4｜票證 v2、緊急卡與打包清單（`drizzle/0008`）
- **多格式條碼**：純前端向量 SVG 渲染 Code 128、Aztec、PDF417，並提供**純瀏覽器本地掃碼／截圖解碼**（動態載入、不存圖、零上傳）。
- **PWA 即時升級**：本 PR 同步更新 PWA 離線快取結構，納入緊急小卡與新票證欄位。
- **打包清單權限**：`personal` 僅本人讀寫；`shared` 團隊裝備所有 `owner`／`editor` 皆可協助打勾；跨旅程複製僅複製本人 `personal` ＋ 該旅程 `shared`（清空舊指派人）。

### PR #5｜匯率與進階分帳（`drizzle/0009`）
- **雙軌財務設計**：
  - **團體結算與銷帳**：嚴格**分幣種各自結算**（JPY 歸 JPY、HKD 歸 HKD），旁附只讀主幣種參考折合值；銷帳後修改舊帳採動態淨額重算，不鎖死歷史帳目，超額時顯示輕量提示徽章。
  - **預算上限與消費儀表板**：採三層匯率（單筆覆寫 → 旅程鎖匯 → Frankfurter 參考價）統一換算至 `base_currency` 統計總花費與分類佔比。
- **餘數與安全**：所有金額以整數最小貨幣單位計算；除不盡餘數採固定可預期自動分配並允許手動微調；CSV 匯出強制跳脫防公式注入；`is_personal` 完全剔除於團體結算與匯出外。

### PR #6｜購物與代購清單（`drizzle/0010`）
- **代購預設歸屬**：填寫 `recipient_name` 之代購項目，一鍵轉入分帳時預設 `is_personal = true`（可選切共用）。
- **單向冪等轉入**：於 DB Transaction 內建立帳目並綁定唯一約束 `linked_expense_id`（防重複轉入回傳 `409`）；轉入後採單向快照，財務頁為唯一金額真相。

### PR #7｜協作防衝突、異動日誌與分享升級（`drizzle/0011`）
- **細粒度樂觀鎖**：`itinerary_items.version` 管控單項編輯，`trips.version` 管控旅程設定與排序／對調；遇 `409` 保留表單草稿並提供重載或確認覆蓋。
- **分享頁安全**：變更密碼立即失效既有解鎖 Cookie；同行者大字精簡模式預設隱藏票證，由 `owner` 自選是否開放顯示 `shared` 票證（`private` 永不公開）。
- **純 Neon 限流**：僅套用於分享密碼驗證、邀請兌換、Maps 短網址解析與外部 API 強制刷新，於寫入時順手清理過期紀錄。

### PR #8｜行程本導航與列印打磨（無 Migration）
- **搜尋範圍**：旅程內全域搜尋（`Cmd+K` ＋ 390px 頂部放大鏡按鈕），嚴格限於當前旅程及登入者可讀資料。
- **列印私密防呆**：自訂列印開關中，`private` 票證與 `is_personal` 帳目預設強制 OFF。

### PR #9｜M2 整合回歸與封板（無新 Migration）
- **離線快照邊界（`tabi-cache-v2.0.0`）**：覆蓋「行程時間軸＋跨日橫幅＋問路卡（`.scanner-safe`）＋緊急小卡＋票證條碼＋打包清單＋分帳摘要」；Open-Meteo 天氣、Frankfurter 參考匯率、異動日誌與 Maps 短網址解析斷網優雅降級。登出必須徹底清空瀏覽器所有 Cache Storage（`caches.keys()`）、IndexedDB、離線 localStorage 並重置 Service Worker。
- **最終 Migration 與查詢效能狀態**：`drizzle/0000`–`0011` 封板；已消除 `persistContainerOrder` 迴圈逐筆 UPDATE（改為單次批次 SQL `CASE`）、`listTripInvitations` 全表掃描 `user` 表（補上 `WHERE user.id IN (...)`）、`listUserTrips` 全列統計查詢（改用 SQL `GROUP BY COUNT`）與 `getTripExpensesOverview` 重複查表。

---

## 4. 明確延後至 Milestone 3 項目（M2 嚴禁偷渡）

- 憑證附件上傳（PDF／截圖）、收據相片與附件離線快取（物件儲存＋10GB 配額防線）
- IndexedDB 離線寫入佇列（Offline Mutation Queue）
- 今日視圖動態強化與景點隨手筆記
- AI 確認信解析（LLM／BYOK）、Resend 電郵／Web Push 通知
- 單項討論留言串、靈感池進階決策投票、旅程回憶總結卡、KML／GeoJSON 匯出
