import Link from "next/link";
import { redirect } from "next/navigation";
import { Plane, Ticket } from "lucide-react";
import { BoardingPassAuthCard } from "@/components/auth/boarding-pass-auth-card";
import { Card } from "@/components/ui/card";
import { isGoogleOAuthEnabled } from "@/lib/auth";
import { getServerSession } from "@/lib/auth-session";
import { CATEGORY_META, ITINERARY_CATEGORIES } from "@/lib/constants";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ next?: string }>;
}

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const safeNext = resolveSafeNextPath(params.next, "/trips");

  const session = await getServerSession();
  if (session) {
    redirect(safeNext);
  }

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
            GATE SIN1 · PHASE 1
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
          <div className="flex flex-wrap gap-1.5 pt-1">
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

        {/* Perforation Divider */}
        <div className="boarding-perforation" />

        {/* Boarding Stub: Direct Auth */}
        <div className="space-y-5 bg-white p-6">
          <BoardingPassAuthCard
            googleEnabled={isGoogleOAuthEnabled}
            nextPath={safeNext}
          />

          <div className="flex items-center justify-between border-t border-dashed border-border pt-3 text-xs text-muted-foreground">
            <span>Phase 1 · 登機證與實體行程本</span>
            <Link
              href="/api/health"
              className="font-mono text-xs text-foreground underline underline-offset-4 hover:text-muted-foreground tabular-nums"
            >
              /api/health
            </Link>
          </div>
        </div>
      </Card>
    </main>
  );
}
