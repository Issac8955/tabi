import { notFound, redirect } from "next/navigation";
import { Calendar, Luggage } from "lucide-react";
import { TripPackingWorkspace } from "@/components/packing/trip-packing-workspace";
import { TripOfflineSyncBar } from "@/components/pwa/trip-offline-sync-bar";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { getTripPackingList } from "@/services/packing";
import { listUserPackingTemplates } from "@/services/packing-templates";

export const dynamic = "force-dynamic";

interface TripPackingPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripPackingPage({ params }: TripPackingPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/packing`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let overview;
  let packingTemplates;
  try {
    [overview, packingTemplates] = await Promise.all([
      getTripPackingList(session.user.id, tripId),
      listUserPackingTemplates(session.user.id),
    ]);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, role, items } = overview;
  const personalCount = items.filter((i) => i.scope === "personal").length;
  const sharedCount = items.length - personalCount;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-6 px-4 py-6">
      {/* Luggage Tag Header Card */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Luggage className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · LUGGAGE TAG &amp; PREP
            </span>
          </div>
          <TripRoleBadge role={role} />
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="font-mono text-xs text-muted-foreground">
                {trip.destination} · 行李打包與行前待辦檢查表
              </p>
              <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
                {trip.title}
              </h1>
            </div>

            <div className="shrink-0 rounded-sm border border-border bg-surface px-3.5 py-2 text-left sm:text-right">
              <p className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                CHECKLIST
              </p>
              <p className="font-mono text-lg font-bold text-foreground tabular-nums">
                {items.length} 項
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-mono text-foreground tabular-nums">
              <Calendar
                className="h-3.5 w-3.5 text-muted-foreground"
                aria-hidden="true"
              />
              {trip.startDate} → {trip.endDate}
            </span>
            <span className="font-mono tabular-nums">
              個人裝備 {personalCount} 項 · 團隊共用 {sharedCount} 項
            </span>
          </div>
        </div>

        <div className="boarding-perforation" />

        <div className="flex flex-wrap items-center justify-between gap-3 bg-surface px-6 py-3 font-mono text-xs text-muted-foreground">
          <span>個人裝備嚴格私密隔離，同團擁有者亦無法查看</span>
          <span>支援一鍵匯入既有旅程打包範本</span>
        </div>
      </Card>

      <TripOfflineSyncBar
        userId={session.user.id}
        trip={trip}
        role={role}
        packingItems={items}
      />

      <TripPackingWorkspace
        overview={overview}
        packingTemplates={packingTemplates}
      />
    </main>
  );
}
