# Tabi（旅）— 協作式旅遊行程與票務中樞

**Tabi** 是一個專為自由行與旅伴設計的協作式旅遊行程規劃工具，以「登機證與實體行程本」為視覺核心，提供純繁體中文介面、目的地當地時區今日視圖（Today View）、安全日數調整保護，以及 100% 免費層營運架構（免綁信用卡）。

---

## 技術棧

- **Framework**：Next.js（App Router）+ TypeScript（Strict Mode）
- **UI & Styling**：Tailwind CSS v4 + shadcn/ui + Lucide Icons
- **Database & ORM**：Neon PostgreSQL（新加坡 `ap-southeast-1`）+ Drizzle ORM（`node-postgres`）
- **Auth**：Better Auth（Google OAuth + Email/密碼）
- **Validation & Testing**：Zod + Vitest（單元測試與真實 PostgreSQL 整合測試）
- **Hosting & CI**：Vercel（`sin1`）+ GitHub Actions（Gitleaks + Lint + Typecheck + Postgres Migration & Test + Build）

---

## 本地開發環境需求

- **Node.js**：`22` LTS（見 `.nvmrc`）
- **套件管理器**：`pnpm`（`packageManager` 已鎖定）
- **資料庫**：Neon PostgreSQL（建議建立 `dev` 與 `test` 兩個獨立 Branch，免本機 Docker）

---

## 快速開始

```bash
# 1. 安裝依賴
pnpm install

# 2. 複製環境變數範本並填入本地 Neon 與 Auth 設定
cp .env.example .env.local

# 3. 執行資料庫 Migration（PR 2 加入 Drizzle Schema 後生效）
pnpm db:migrate

# 4. 啟動開發伺服器
pnpm dev
```

開啟 `http://localhost:3000`。

---

## 常用指令

| 指令 | 說明 |
| :--- | :--- |
| `pnpm dev` | 啟動 Next.js 開發伺服器 |
| `pnpm build` | 建置 Production 版本 |
| `pnpm lint` | 執行 ESLint 檢查 |
| `pnpm typecheck` | 執行 TypeScript 型別檢查（`tsc --noEmit`） |
| `pnpm test` | 執行 Vitest 單元與整合測試 |
| `pnpm db:migrate` | 套用 Drizzle SQL Migrations |
| `pnpm vercel-build` | Vercel 部署專用（先跑 Migration 再建置） |

---

## 相關文件

- [產品規格與路線圖 (`SPEC.md`)](SPEC.md)
- [開發規範與資安護欄 (`AGENTS.md`)](AGENTS.md)
- [設計系統規範 (`docs/DESIGN.md`)](docs/DESIGN.md)
