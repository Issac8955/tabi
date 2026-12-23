# Tabi 設計系統規範 v2（docs/DESIGN.md）

> **版本**：v2.0（雙主題登機證紙感系統：日間紙感 Daylight Boarding Pass ＋ 夜間航班 Night Flight）

---

## 一、語言與語氣（純繁體中文）

- **介面語言**：純繁體中文（結合香港／台灣日常旅遊用語，例如「行程」、「登機證」、「靈感清單」、「下一站」、「出示當地地址」）。
- **文案風格**：精簡、直接、克制。減少無意義的修飾語與冗長副標題，讓日期、時間、地點與狀態成為畫面的主角。

---

## 二、雙主題視覺架構：登機證與實體行程本（Tactile Boarding Pass & Notebook）

Tabi 的介面參考實體登機證、車票票根與紙本旅遊手帳，並為夜間機艙與紅眼航班場景建立獨立的深色紙感分支：

1. **日間紙感（Daylight Boarding Pass，預設 `:root`）**：溫暖微黃的紙張底色、銳利易讀的黑墨排版、等寬字體標註的時間與航班編號、細緻 `1px` 分隔線與虛線撕口。
2. **夜間航班（Night Flight，`.dark`）**：低對比護眼深炭灰紙質背景（嚴禁使用刺眼純黑 `#000000`），搭配柔和微暖米灰文字色（避免純白高反光）、清晰層次的卡片與表面色階，以及柔和虛線撕票邊框，確保長途飛行與低光源閱讀時不刺眼。
3. **純裝置端三段式主題引擎（`system` / `light` / `dark`）**：
   - 主題偏好僅儲存於使用者裝置端（Cookie `tabi_theme`，屬性 `Path=/; Max-Age=31536000; SameSite=Lax`，並與 `localStorage["tabi:theme"]` 雙向同步），不寫入資料庫，登出離線清除亦不破壞裝置外觀偏好。
   - 公開分享頁 `/share/[token]` 完全跟隨訪客自身裝置設定與獨立切換，不受旅程建立者主題影響。
   - SSR 階段由 Server 讀取 `tabi_theme` Cookie，並於 `<head>` 注入極簡同步腳本於首次繪製（First Paint）前解析 `system` 偏好，確保零閃白（Anti-FOUC）與零 Hydration 警告。

---

## 三、雙主題色票系統（對應 Tailwind CSS v4 & shadcn/ui CSS Variables）

### 1. 紙張表面與墨水層級

| 用途 | 日間名稱 | 日間 Hex | 夜間名稱 | 夜間 Hex | CSS Variable |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 頁面底色 | 紙感底色 | `#F7F5F0` | 暖深炭灰紙底 | `#141311` | `--background` |
| 票卡外框／標頭 | 票卡米白 | `#FCFBF8` | 炭灰票卡底 | `#1C1B18` | `--card` |
| 票根內頁／輸入框表面 | 票卡純白 | `#FFFFFF` | 深煤票根面 | `#22201D` | `--surface` |
| 彈窗／下拉選單表面 | 浮層純白 | `#FFFFFF` | 浮層炭灰 | `#24221F` | `--popover` |
| 主文字 | 主墨水字 | `#181715` | 微暖米灰墨 | `#EBE7DF` | `--foreground` |
| 次要文字／註釋 | 鉛筆灰 | `#6B665E` | 暖霧鉛筆灰 | `#A59F94` | `--muted-foreground` |
| 細線邊框／虛線 | 票根細線 | `#E2DDD3` | 炭灰票根線 | `#34312B` | `--border` |
| 輸入框邊線 | 票根細線 | `#E2DDD3` | 深炭輸入框線 | `#3D3932` | `--input` |
| 次要底塊／Tab 軌道 | 淺紙灰 | `#EFECE4` | 深炭次要底 | `#282622` | `--muted` / `--secondary` |
| 互動懸停底塊 | 淺紙灰 | `#EFECE4` | 炭灰懸停底 | `#2F2C27` | `--accent` |
| 主行動按鈕／焦點 | 黑墨主鍵 | `#181715` / 字 `#FCFBF8` | 暖米主鍵 | `#EBE7DF` / 字 `#181715` | `--primary` / `--primary-foreground` |
| 警示／刪除 | 硃砂印紅 | `#C84B31` / 字 `#FFFFFF` | 柔珊瑚紅 | `#EF7D67` / 字 `#181715` | `--destructive` / `--destructive-foreground` |

> 對比度檢核（夜間航班）：`#EBE7DF` 於 `#141311` / `#1C1B18` / `#22201D` 對比度 >= `13.2:1`；`#A59F94` 於 `#141311` / `#1C1B18` / `#22201D` 對比度 >= `5.75:1`；`#EF7D67` 於 `#22201D` 對比度 >= `5.69:1`，全數符合 WCAG AA。

### 2. 七類行程分類印章色（低飽和、WCAG AA 對比度校準）

印章採極簡 `1px` 邊框與微透明印章底色（`color-mix(in srgb, var(--stamp-*) 14%, transparent)`），呈現橡皮印章蓋在紙上的質感，不使用高飽和漸層或霓虹色。夜間模式將 7 色明度重新校準，確保在 `#1C1B18` 與 `#22201D` 疊加 `14%` 印章底色下對比度均 >= `5.0:1`（WCAG AA）：

| 分類 (`category`) | 中文標籤 | 日間 Hex | 夜間 Hex | CSS Variable |
| :--- | :--- | :--- | :--- | :--- |
| `flight` | 航班 | `#2B4C7E` | `#8BB4EC` | `--stamp-flight` |
| `lodging` | 住宿 | `#2D6A4F` | `#78C7A3` | `--stamp-lodging` |
| `food` | 餐飲 | `#C84B31` | `#F28B73` | `--stamp-food` |
| `attraction` | 景點 | `#C97B2A` | `#E8A85E` | `--stamp-attraction` |
| `transit` | 交通 | `#4A5D73` | `#9CB4CF` | `--stamp-transit` |
| `shopping` | 購物 | `#7B4B6A` | `#D39BBF` | `--stamp-shopping` |
| `other` | 其他 | `#5C574F` | `#B4AEA3` | `--stamp-other` |

---

## 四、高對比白底防呆區（Scanner-Safe Surface）與列印保護

1. **`.scanner-safe` 強制非反轉白底規則**：
   - 紅外線閘機／機場掃碼器與夜間計程車司機辨識場景不可受深色模式反轉影響。
   - `.scanner-safe` 容器內部強制鎖定 `color-scheme: light`、純白底 `#FFFFFF`、深黑字 `#111111`、足夠靜區留白（Quiet Zone），並將語意 CSS 變數重設為日間高對比值。
   - **強制適用範圍**：
     - 全屏 SVG QR 碼／條碼票證出示卡（`TicketCheckinDialog`）
     - 全屏「出示當地地址」卡（`LocalAddressDialog`）及問路／的士全屏卡
     - 全屏「雙語站牌卡」（`BilingualStationCardDialog`）
2. **列印防呆保護（`@media print`）**：
   - 無論使用者當前是否啟用夜間航班深色模式，進入列印預覽或列印登機證行程本時，`@media print` 強制將所有主題變數回退為日間純白底 `#FFFFFF` 與黑墨 `#181715` 紙感色票，避免印出深色背景浪費墨水。

---

## 五、Leaflet OpenStreetMap 地圖深色適配規範

1. **圖磚與 Referrer 紅線**：嚴格沿用 OpenStreetMap 官方標準圖磚 `https://tile.openstreetmap.org/{z}/{x}/{y}.png` 並於圖磚元素顯式強制 `referrerPolicy: "strict-origin"`，不引入外部暗色圖磚供應商，不設定錯誤的 `crossOrigin`。
2. **純 CSS 圖磚調暗濾鏡**：僅對 `.dark .tabi-leaflet-root .leaflet-tile-pane` 套用 `filter: invert(100%) hue-rotate(180deg) brightness(88%) contrast(88%) saturate(80%)`；自訂路線折線、編號圖釘（`.tabi-leaflet-marker`）、縮放控制項、Attribution 與 Tooltip／Popup 絕不被反轉，並同步切換為深色語意表面與邊框。

---

## 六、字體排印（Typography）

- **正文字體**：`Noto Sans TC`（weights: `400`, `500`, `700`）。
- **等寬數字字體**：`JetBrains Mono`（weights: `400`, `500`, `600`），配合 `font-variant-numeric: tabular-nums`。
- **等寬字體適用範圍**：
  - 行程時間（`09:30`–`11:00`）
  - 天數編號（`DAY 01`、`DAY 02`）
  - IANA 時區與貨幣代碼（`Asia/Tokyo`、`HKD`）
  - 倒數天數、行程筆數統計與登機證代碼

---

## 七、結構語言（Structural Language）

1. **登機證標頭與虛線撕口（Boarding Pass Header & Perforation）**：
   - 入口登入卡與旅程頂部標頭採用登機證比例，以水平虛線（`border-dashed border-border`）搭配左右小半圓缺口模擬票券撕口。
2. **票根行程卡片（Stub Itinerary Card）**：
   - 左側為固定寬度（如 `68px`–`80px`）的等寬時間欄（`bg-card`），右側（`bg-surface`）以垂直虛線（`border-l border-dashed border-border`）分隔出分類印章、標題、地點、備註與快速操作按鈕（導航、`▲ / ▼` 排序、出示當地地址）。
3. **邊框與圓角**：
   - 使用細緻 `1px solid var(--border)` 邊線搭配克制微圓角（`6px`–`8px`），以平面紙張層次區隔資訊，不靠厚重陰影製造立體感。
4. **高對比「出示當地地址」全屏放大卡**：
   - 手機端一鍵開啟全屏 `.scanner-safe` 純白高對比視圖（`#FFFFFF` 底配 `#111111` 特大字體），完整顯示 `localAddress`（無當地地址時回退顯示 `address` / `locationName`）與目的地名稱，免滾動且頂部／底部皆可單手關閉。

---

## 八、M2 新增介面元件規範（分日色票、印章、交通卡與同行者模式）

### 1. 全旅程分日路線色票與常駐地標標記（`DAY_ROUTE_COLORS` & `trip_pins`）
- **分日路線 7 色輪替**：全旅程互動地圖與圖層篩選按鈕依 `dayIndex % 7` 輪替採用低飽和紙感墨水色票：
  - Day 1：`#2B4C7E`（航班藍）
  - Day 2：`#C84B31`（硃砂紅）
  - Day 3：`#2D6A4F`（松葉綠）
  - Day 4：`#C97B2A`（琥珀橘）
  - Day 5：`#4A5D73`（鐵道藍灰）
  - Day 6：`#7B4B6A`（梅紫）
  - Day 7：`#5C574F`（石墨灰）
- **5 類常駐地標短碼標記（`TRIP_PIN_CATEGORY_META`）**：於路線地圖以獨立 `.tabi-leaflet-pin-marker` 圖釘呈現，不受單日開關隱藏：`hotel`（酒店／宿，`--stamp-lodging`）、`station`（車站／站，`--stamp-transit`）、`convenience`（便利店／店，`--stamp-attraction`）、`meeting`（集合點／集，`--stamp-flight`）、`other`（參考地標／標，`--stamp-other`）。

### 2. 預訂狀態印章（`BookingStatusStamp`）
- 沿用 `1px` 邊框與 `12%` 印章底色之等寬小標籤（`font-mono text-[10px]`）：
  - `unbooked`（未訂，`--stamp-other`）
  - `booked`（已預約，`--stamp-lodging`）
  - `waitlist`（候補，`--stamp-attraction`）
  - `cancelled`（已取消，`--stamp-food`，配合標題 `line-through`）

### 3. 交通銜接卡（`TransitMetaStrip`）
- 內嵌於行程票根右側的虛線票根區（`border border-dashed border-border bg-card`），支援 8 種交通模式（鐵路、巴士、航班、自駕、包車、渡輪、步行、其他）。
- 以 `JetBrains Mono` + `tabular-nums` 等寬呈現車次／路線名稱、月台／閘口、車程時間、預估車費與接駁備註，確保班次與時間對齊清晰可辨。

### 4. 同行者大字精簡模式（`PublicShareCompanionView`）
- 專為不擅操作複雜編輯器的長輩／同行旅伴設計，採用高對比單欄卡片排版：
  - 放大集合時間徽章（`text-base font-bold font-mono`）、地點標題（`text-xl font-bold`）與地址字級（`text-base`）。
  - 每站提供全寬／大尺寸「問路／的士全屏卡」按鈕（`h-10`），一鍵展開 `.scanner-safe` 純白黑字大字地址卡與撥號按鈕。
  - 預設隱藏所有團隊與個人票證憑證，僅在 `owner` 主動啟用 `showSharedTickets` 時才顯示團隊共用票證（`private` 票證永不公開）。

---

## 九、禁用清單（Anti-AI-Slop Rules）

在 Tabi 任何頁面與元件中，**嚴禁出現以下設計反模式**：

1. **嚴禁紫藍漸層**：禁止使用紫／藍／粉霓虹漸層背景、文字漸層或漸層按鈕。
2. **嚴禁大圓角配厚重浮空陰影**：禁止 `rounded-2xl`/`rounded-3xl` 搭配 `shadow-xl`/`shadow-2xl` 或毛玻璃（glassmorphism）卡片。
3. **嚴禁所有圖示統一塞進淺色圓圈**：Lucide 圖示應直接俐落呈現或配合文字標籤，禁止每個列表項都套一個相同尺寸的淡色圓底 Icon 容器。
4. **嚴禁登入後空洞行銷 Hero Banner**：未登入 `/` 僅顯示登機證登入卡；登入後 `/trips` 直接進入實用旅程列表與操作，不放置佔版面的歡迎海報或無用數據裝飾圖表。

---

## 十、Milestone 3（v3.0）視覺延伸規範

> 本章節於 M3 PR #0 追加，延續「登機證與實體行程本」、雙主題（日間紙感／夜間航班深色）、`.scanner-safe` 與 `390px` 手機優先規範，作為 M3 PR #1–#8 介面實作標準。

### 1. 新增實體印章體系（低飽和度紙本墨印風格）
延續七類分類印章的橡皮墨印質感（`1px` 邊框 ＋ 低飽和微透明底色，`font-mono` 等寬字體與 `tabular-nums`），禁止使用高飽和霓虹色或漸層：
- **`ARCHIVED · 唯讀回憶冊`**：採用低飽和灰藍／復古墨灰雙框橫幅與印章（例如日間 `#4A5D73`／夜間 `#9CB4CF` 配 `border-double` 或雙細框），置於已歸檔旅程標頭與卡片列表，明確傳達「已鎖定、唯讀保存」狀態。
- **`OFFLINE READY`**：採用護照墨綠／松石印章（例如日間 `#2D6A4F`／夜間 `#78C7A3`），於登機前一鍵離線預載完成後蓋上，並於旁側以 `font-mono` 標註最後同步時間戳。
- **`ARRIVED`**：採用到達打卡圓／方印章（日間 `#2D6A4F`／夜間 `#78C7A3`），明確標示實際抵達時間（`HH:mm`），蓋於已打卡之現場行程票根卡片。
- **`即將到期`**：採用低飽和琥珀色警示章（`--stamp-attraction`，日間 `#C97B2A`／夜間 `#E8A85E`），專用於護照效期或旅遊保單到期少於 180 天之提醒標記。

### 2. 個人常備匣與入境速查卡
- **個人常備匣預設遮罩與按需解密**：常客會員號、保單號與護照號碼於列表卡片預設採遮罩呈現（如 `•••• •••• 1234`），單行右側內置精簡「眼睛展開（按需解密顯示）」與「一鍵複製」微互動按鈕，避免在機場或公共場合側視外洩。
- **入境申報速查專卡（`.scanner-safe` 強制保護）**：整合目的地住宿地址、當地電話、入出境班機編號與保單／聯絡摘要之入境申報速查專卡，**強制套用 `.scanner-safe` 高對比純白底 `#FFFFFF` ＋ 深黑字 `#111111` 規範**，確保於機場過關強光或開啟夜間航班深色模式下仍一眼清晰可讀。

### 3. 離線狀態藥丸與衝突調解抽屜
- **頂部導覽固定輕量狀態藥丸**：依當前連線與佇列狀態切換呈現 `Online`、`Offline` 或 `N 筆待同步`（搭配 `font-mono text-[11px] tabular-nums`），於 `390px` 手機寬度下必須精簡排版，不得擠壓或截斷旅程主標題。
- **衝突調解抽屜（Conflict Resolution Drawer）**：逐筆列出同步失敗之離線操作，**明確區分錯誤碼與原因標籤**（例如已歸檔寫入攔截 `403` vs 樂觀鎖版本衝突 `409`），提供「一鍵複製草稿」按鈕供使用者保留輸入內容，以及安全重試或捨棄操作。

### 4. 純前端 SVG／Canvas 匯出鐵律（PR #7 票根回顧與護照印章）
- **零外部資源與零 CSS Variables 依賴**：匯出用之 SVG 模板與 Canvas 繪圖流程（橫卡、IG Story 9:16 豎圖、清數紀念卡、年度出遊總結、護照城市印章牆）**嚴禁**在 `<svg>` 內部依賴外部字體檔（`@font-face` / Google Fonts URL）或 `var(--*)` CSS Variables，防止跨瀏覽器與 Safari Canvas 沙盒繪製時甩色、缺字或跑版。
- **內聯色盤與安全系統字體堆疊**：所有筆畫與填色必須使用**內聯明確 Hex／RGBA 色值**（支援日間紙感、夜間航班深色、`.scanner-safe` 三組靜態色盤切換），並指定安全 CJK 系統字體堆疊（如 `"Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif` 與 `"JetBrains Mono", ui-monospace, monospace`）。
- **行動端儲存體驗**：產生 PNG Blob 後，於支援原生分享的 iOS PWA 環境優先觸發 `navigator.share({ files })` 便於直接儲存至系統相簿，不支援時優雅退回下載連結。

### 5. `390px` 手機優先約束
- Milestone 3 新增之所有高密度互動面板——包含**匯率與退稅速算機、Plan B 距離排序清單、單項留言／多選一投票抽屜、公數現金袋收支操作及衝突調解抽屜**——於 `390px` 視窗寬度下**嚴禁出現橫向捲動（`scrollWidth <= clientWidth`）**。
- 所有主要行動按鈕、打卡蓋章鈕、遮罩展開與複製鈕必須維持至少 **`44×44px` 觸控熱區**（或透過等大透明點擊區域補足），確保單手握持與行進間點擊準確。

### 6. 手機版行程導覽系統（PR #3.5：分段切換、吸頂日期索引列與全覽摺疊摘要）
- **頂層行程／靈感池分段切換（Segmented Control）**：
  - 軌道採用 `bg-secondary/70` 配 `1px solid var(--border)`，啟用分段以紙感卡片 `bg-surface` 與 `font-semibold` 區隔（日間 `#FFFFFF`／夜間 `#22201D`），未啟用分段維持鉛筆灰 `text-muted-foreground`；右側靈感池內嵌等寬計數徽章（`font-mono text-[11px] tabular-nums`），全體切換按鈕高度 `min-h-[44px]`。
  - 手機版（`< lg`）將靈感池自時間軸底部抽離，確保用戶於任一天數皆可 **1 Tap 直達靈感池**；桌面版（`>= lg`）維持雙欄拖曳體驗並保留頂部分段直達全寬靈感池之能力。
- **吸頂手帳日期索引列（Sticky Notebook Day Index Bar）**：
  - 緊貼 `TripTabsNav` 下方（透過動態 `--tabi-trip-nav-height` 吸頂對齊），並將水平捲動嚴格封裝於索引條內部（`tabi-tabs-scroll overflow-x-auto`），`390px` 視口下嚴禁整頁出現水平溢出（`scrollWidth <= clientWidth`）。
  - 頁籤包含 `[全覽]` 與 `[D1]`..`[Dn]`（`min-h-[44px]`、`min-w-[52px]`/`[54px]`），附等寬簡短月/日（`3/1`）；選中頁籤套用黑墨／暖米紙本反轉高亮（`bg-primary text-primary-foreground border-foreground`），進行中旅程的當天頁籤加蓋低飽和 `今日` 印章（`--stamp-food`）。
- **全覽單日收合摘要卡（Collapsed Day Summary Card）**：
  - 全覽模式下每日標題列具備 `44×44px` 收合觸發鈕，工具列提供一鍵「全部收合 / 全部展開」。
  - 單日收合時壓縮為高資訊密度票卡（`bg-card` + `border-border`）：主按鈕區（`min-h-[48px]`）呈現 `Day X · M/D (週幾) · N 站`、精簡狀態章（`今日`、`全數到達`、`鎖定 N`）與前 2–3 個景點截斷預覽（`…`），右側虛線分隔（`border-l border-dashed border-border`）保留 `D{X} 專注` 快捷按鈕（`min-h-[44px] min-w-[48px]`）。

### 7. 點對點交通銜接與轉乘助手（PR #4.5：結構化票根卡、警示印章與 `.scanner-safe` 雙語站牌卡）
- **結構化交通銜接卡（`TransitLegConnectorCard`）**：
  - 置於時間軸相鄰兩張行程票根之間，採緊湊虛線票根風格（`border-dashed border-border bg-card`），確保於 `390px` 視口下自動換行零橫向溢出；所有快捷操作鈕（「即時查車」、「雙語站牌卡」、「編輯班次」、「改搭下一班」）高度均維持 **`min-h-[44px]`**。
  - 頂行以 `JetBrains Mono` + `tabular-nums` 呈現交通方式印章、路線／班次名、月台／乘車處、預定起訖時間、估算分鐘數、直線距離與車費備註；旅程當日動態顯示「距離出發去下一站尚餘 XX 分鐘」即時倒數。
  - 若設有備用下一班時間，次行以內嵌虛線票根條顯示 `備用下一班 HH:MM` 與「改搭下一班」快捷按鈕（已歸檔或 `viewer` 自動隱藏）。
- **天氣感知與轉乘緩衝警示章**：
  - **天氣感知改搭提醒**：短距離（`<= 1.8 km`）遇降雪、大雨／雷暴或強陣風時，顯示低飽和琥珀警示章（`--stamp-attraction`），提示「建議搭車／的士」並以 `1.35×` 估算步行時間。
  - **轉乘緩衝防呆印章**：一般天氣緩衝 `< 15` 分鐘、惡劣天氣 `< 25` 分鐘時顯示「轉乘緩衝不足」警示章（`--stamp-attraction`）；若下一站已標記時間鎖定（`isTimeLocked`）且緩衝不足或超時，升級為高醒目 `--destructive` 硃砂／珊瑚紅警示框與印章。
- **`.scanner-safe` 雙語站牌全屏卡（`BilingualStationCardDialog`）**：
  - 強制套用 `.scanner-safe` 純白底 `#FFFFFF` 與深黑字 `#111111`（夜間航班深色模式下亦絕不反轉）。
  - 頂部內建「我要上車 (Boarding)」／「我要落車 (Alighting)」雙段切換（`min-h-[44px]`），中央以特大字號（`text-4xl sm:text-6xl`）呈現當地原文站名（如 `美瑛駅前`），輔以中文譯名、路線名、月台／乘車處、班次時間與一鍵複製站名按鈕。
