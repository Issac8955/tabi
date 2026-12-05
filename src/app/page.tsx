import { redirect } from "next/navigation";
import { Plane, Ticket } from "lucide-react";
import { BoardingPassAuthCard } from "@/components/auth/boarding-pass-auth-card";
import {
  LandingAtmosphereLayer,
  LandingNotebookPreview,
} from "@/components/auth/landing-notebook-preview";
import { Card } from "@/components/ui/card";
import { isGoogleOAuthEnabled } from "@/lib/auth";
import { getServerSession } from "@/lib/auth-session";
import { CATEGORY_META, ITINERARY_CATEGORIES } from "@/lib/constants";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

export const dynamic = "force-dynamic";

interface HomePageProps {
  searchParams: Promise<{ next?: string }>;
}

const STUB_BARCODE_BARS = [
  { x: 0, w: 3 },
  { x: 5, w: 1.5 },
  { x: 9, w: 2 },
  { x: 13, w: 4 },
  { x: 19, w: 1.5 },
  { x: 23, w: 3 },
  { x: 28, w: 1.5 },
  { x: 32, w: 2.5 },
  { x: 37, w: 1.5 },
  { x: 41, w: 3.5 },
  { x: 47, w: 2 },
  { x: 51, w: 1.5 },
  { x: 55, w: 3 },
  { x: 60, w: 2 },
  { x: 65, w: 4 },
  { x: 71, w: 1.5 },
  { x: 75, w: 2.5 },
  { x: 80, w: 1.5 },
  { x: 84, w: 3 },
  { x: 89, w: 2 },
  { x: 93, w: 1.5 },
  { x: 97, w: 3.5 },
  { x: 103, w: 2 },
  { x: 108, w: 1.5 },
  { x: 112, w: 3 },
  { x: 117, w: 2 },
] as const;

export default async function HomePage({ searchParams }: HomePageProps) {
  const params = await searchParams;
  const safeNext = resolveSafeNextPath(params.next, "/trips");

  const session = await getServerSession();
  if (session) {
    redirect(safeNext);
  }

  return (
    <div className="tabi-dot-grid relative min-h-screen overflow-x-clip bg-background">
      <LandingAtmosphereLayer />

      <main className="tabi-page-enter relative z-10 mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center px-4 py-8 lg:py-12">
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,440px)] lg:gap-x-10 lg:gap-y-6">
          {/* Section 1: Brand Identity & 7 Category Stamps */}
          <section className="space-y-3.5 lg:col-start-1 lg:row-start-1">
            <div className="space-y-1.5">
              <p className="font-mono text-xs tracking-wider text-muted-foreground uppercase">
                協作式旅遊行程與票務中樞
              </p>
              <h1 className="text-3xl font-bold tracking-tight text-foreground sm:text-4xl">
                Tabi 旅本
              </h1>
            </div>

            <p className="max-w-lg text-sm leading-relaxed text-muted-foreground">
              為自由行與旅伴準備的登機證式行程本：按目的地時區切換「今日視圖」、安全保留縮短日數的靈感項目，並整合票證庫與多幣種分帳結算。
            </p>

            {/* 7 Category Stamps Preview */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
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
          </section>

          {/* Section 2: Hero Boarding Pass Login Card (prioritized in mobile first screen) */}
          <section className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:self-center">
            <Card className="overflow-hidden border-border bg-card">
              {/* Boarding Pass Header */}
              <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
                <div className="flex items-center gap-2">
                  <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
                  <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                    TABI · BOARDING PASS
                  </span>
                </div>
                <span className="font-mono text-xs font-medium text-muted-foreground tabular-nums">
                  GATE SIN1
                </span>
              </div>

              {/* Route Strip */}
              <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                <span className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                  PASSENGER CHECK-IN
                </span>
                <div className="flex items-center gap-1.5 rounded-sm border border-border bg-white px-2.5 py-1 font-mono text-xs text-foreground tabular-nums">
                  <Plane className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>HKG → Everywhere</span>
                </div>
              </div>

              {/* Perforation Divider */}
              <div className="boarding-perforation" />

              {/* Boarding Stub: Direct Auth */}
              <div className="bg-white p-5 sm:p-6">
                <BoardingPassAuthCard
                  googleEnabled={isGoogleOAuthEnabled}
                  nextPath={safeNext}
                />
              </div>

              {/* Stub Barcode Footer */}
              <div className="flex items-center justify-between gap-3 border-t border-dashed border-border bg-secondary/40 px-5 py-3">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 120 20"
                  className="h-4 w-28 text-foreground/45"
                  fill="currentColor"
                >
                  {STUB_BARCODE_BARS.map((bar) => (
                    <rect
                      key={bar.x}
                      x={bar.x}
                      y={0}
                      width={bar.w}
                      height={20}
                    />
                  ))}
                </svg>
                <span className="font-mono text-[10px] tracking-widest text-muted-foreground uppercase tabular-nums">
                  SIN1 · BOARDING PASS
                </span>
              </div>
            </Card>
          </section>

          {/* Section 3: Tactile Notebook Preview Stack */}
          <section className="lg:col-start-1 lg:row-start-2">
            <LandingNotebookPreview />
          </section>
        </div>
      </main>
    </div>
  );
}
