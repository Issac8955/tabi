# Tabi 設計系統規範（docs/DESIGN.md）

## 一、語言與語氣（純繁體中文）

- **介面語言**：純繁體中文（結合香港／台灣日常旅遊用語，例如「行程」、「登機證」、「靈感清單」、「下一站」、「出示當地地址」）。
- **文案風格**：精簡、直接、克制。減少無意義的修飾語與冗長副標題，讓日期、時間、地點與狀態成為畫面的主角。

---

## 二、視覺主題：登機證與實體行程本（Tactile Boarding Pass & Notebook）

Tabi 的介面參考實體登機證、車票票根與紙本旅遊手帳：溫暖微黃的紙張底色、銳利易讀的黑墨排版、等寬字體標註的時間與航班編號、細緻 `1px` 分隔線與虛線撕口。

---

## 三、色票系統（對應 shadcn/ui CSS Variables）

### 1. 紙張表面與墨水層級

| 用途 | 名稱 | Hex | CSS Variable |
| :--- | :--- | :--- | :--- |
| 頁面底色 | 紙感底色 | `#F7F5F0` | `--background` |
| 卡片／票卡表面 | 票卡米白／純白 | `#FCFBF8` / `#FFFFFF` | `--card` |
| 主文字 | 主墨水字 | `#181715` | `--foreground` |
| 次要文字／註釋 | 鉛筆灰 | `#6B665E` | `--muted-foreground` |
| 細線邊框／虛線 | 票根細線 | `#E2DDD3` | `--border` |
| 次要底塊 | 淺紙灰 | `#EFECE4` | `--muted` / `--secondary` |

### 2. 七類行程分類印章色（低飽和、可讀性優先）

印章採極簡邊框與微透明印章底色（約 8%–10% 不透明度），呈現橡皮印章蓋在紙上的質感，不使用高飽和漸層或霓虹色：

| 分類 (`category`) | 中文標籤 | Hex | CSS Variable |
| :--- | :--- | :--- | :--- |
| `flight` | 航班 | `#2B4C7E` | `--stamp-flight` |
| `lodging` | 住宿 | `#2D6A4F` | `--stamp-lodging` |
| `food` | 餐飲 | `#C84B31` | `--stamp-food` |
| `attraction` | 景點 | `#C97B2A` | `--stamp-attraction` |
| `transit` | 交通 | `#4A5D73` | `--stamp-transit` |
| `shopping` | 購物 | `#7B4B6A` | `--stamp-shopping` |
| `other` | 其他 | `#5C574F` | `--stamp-other` |

---

## 四、字體排印（Typography）

- **正文字體**：`Noto Sans TC`（weights: `400`, `500`, `700`）。
- **等寬數字字體**：`JetBrains Mono`（weights: `400`, `500`, `600`），配合 `font-variant-numeric: tabular-nums`。
- **等寬字體適用範圍**：
  - 行程時間（`09:30`–`11:00`）
  - 天數編號（`DAY 01`、`DAY 02`）
  - IANA 時區與貨幣代碼（`Asia/Tokyo`、`HKD`）
  - 倒數天數、行程筆數統計與登機證代碼

---

## 五、結構語言（Structural Language）

1. **登機證標頭與虛線撕口（Boarding Pass Header & Perforation）**：
   - 入口登入卡與旅程頂部標頭採用登機證比例，以水平虛線（`border-dashed border-[#E2DDD3]`）搭配左右小半圓缺口模擬票券撕口。
2. **票根行程卡片（Stub Itinerary Card）**：
   - 左側為固定寬度（如 `68px`–`80px`）的等寬時間欄，右側以垂直虛線（`border-l border-dashed border-[#E2DDD3]`）分隔出分類印章、標題、地點、備註與快速操作按鈕（導航、`▲ / ▼` 排序、出示當地地址）。
3. **邊框與圓角**：
   - 使用細緻 `1px solid #E2DDD3` 邊線搭配克制微圓角（`6px`–`8px`），以平面紙張層次區隔資訊，不靠厚重陰影製造立體感。
4. **高對比「出示當地地址」全屏放大卡**：
   - 手機端一鍵開啟全屏純白高對比視圖（`#FFFFFF` 底配 `#181715` 特大字體），完整顯示 `localAddress`（無當地地址時回退顯示 `address` / `locationName`）與目的地名稱，免滾動且頂部／底部皆可單手關閉。

---

## 六、禁用清單（Anti-AI-Slop Rules）

在 Tabi 任何頁面與元件中，**嚴禁出現以下設計反模式**：

1. **嚴禁紫藍漸層**：禁止使用紫／藍／粉霓虹漸層背景、文字漸層或漸層按鈕。
2. **嚴禁大圓角配厚重浮空陰影**：禁止 `rounded-2xl`/`rounded-3xl` 搭配 `shadow-xl`/`shadow-2xl` 或毛玻璃（glassmorphism）卡片。
3. **嚴禁所有圖示統一塞進淺色圓圈**：Lucide 圖示應直接俐落呈現或配合文字標籤，禁止每個列表項都套一個相同尺寸的淡色圓底 Icon 容器。
4. **嚴禁登入後空洞行銷 Hero Banner**：未登入 `/` 僅顯示登機證登入卡；登入後 `/trips` 直接進入實用旅程列表與操作，不放置佔版面的歡迎海報或無用數據裝飾圖表。
