import Link from "next/link";
import { Plane, Ticket } from "lucide-react";
import { Card } from "@/components/ui/card";
import { CATEGORY_META, ITINERARY_CATEGORIES } from "@/lib/constants";

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center px-4 py-10">
      <Card className="overflow-hidden border-border bg-card">
        {/* Boarding Pass Header */}
        <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · BOARDING PASS
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            SIN1 · PHASE 1
          </span>
        </div>

        {/* Main Identity Block */}
        <div className="space-y-4 p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <p className="font-mono text-xs text-muted-foreground uppercase tracking-wider">
                協作式旅遊行程與票務中樞
              </p>
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                Tabi 旅本
              </h1>
            </div>
            <div className="flex items-center gap-1.5 rounded-sm border border-border bg-white px-2.5 py-1 font-mono text-xs text-foreground tabular-nums">
              <Plane className="h-3.5 w-3.5" aria-hidden="true" />
              <span>HKG → NRT</span>
            </div>
          </div>

          <p className="text-sm leading-relaxed text-muted-foreground">
            為自由行與旅伴準備的登機證式行程本：按目的地時區切換「今日視圖」、安全保留縮短日數的靈感項目，並以免費地圖連結快速出發。
          </p>

          {/* 7 Category Stamps Preview */}
          <div className="space-y-2 pt-1">
            <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              行程分類印章
            </p>
            <div className="flex flex-wrap gap-2">
              {ITINERARY_CATEGORIES.map((category) => {
                const meta = CATEGORY_META[category];
                return (
                  <span
                    key={category}
                    style={{
                      color: meta.color,
                      borderColor: meta.color,
                      backgroundColor: `${meta.color}14`,
                    }}
                    className="inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-medium tracking-wide"
                  >
                    {meta.label}
                  </span>
                );
              })}
            </div>
          </div>
        </div>

        {/* Perforation Divider */}
        <div className="boarding-perforation" />

        {/* Stub Footer */}
        <div className="flex flex-col gap-3 bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-muted-foreground">
            登入與資料庫連線將於 PR 2 啟用。
          </p>
          <Link
            href="/api/health"
            className="font-mono text-xs text-foreground underline underline-offset-4 hover:text-muted-foreground tabular-nums"
          >
            /api/health
          </Link>
        </div>
      </Card>
    </main>
  );
}
