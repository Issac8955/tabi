import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import {
  ArrowLeft,
  Calendar,
  Compass,
  Receipt,
  Settings,
  Ticket,
} from "lucide-react";
import { TripOfflineSyncBar } from "@/components/pwa/trip-offline-sync-bar";
import { TripTicketsWorkspace } from "@/components/tickets/trip-tickets-workspace";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { getTripTicketsOverview } from "@/services/tickets";

export const dynamic = "force-dynamic";

interface TripTicketsPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripTicketsPage({ params }: TripTicketsPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/tickets`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let overview;
  try {
    overview = await getTripTicketsOverview(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, role, tickets } = overview;
  const canEdit = role === "owner" || role === "editor";
  const privateCount = tickets.filter((t) => t.visibility === "private").length;
  const sharedCount = tickets.length - privateCount;

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8">
      {/* Top Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link href={`/trips/${trip.id}`}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回行程本</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/today`}>
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span>今日視圖</span>
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/expenses`}>
              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
              <span>記帳分帳</span>
            </Link>
          </Button>

          <Button asChild variant="outline" size="sm" className="bg-white">
            <Link href={`/trips/${trip.id}/settings`}>
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{canEdit ? "旅程設定" : "旅程資訊"}</span>
            </Link>
          </Button>
        </div>
      </div>

      {/* Boarding Pass Vault Header */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · TICKET VAULT
            </span>
          </div>
          <TripRoleBadge role={role} />
        </div>

        <div className="space-y-4 p-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-1">
              <p className="font-mono text-xs text-muted-foreground">
                {trip.destination} · 訂位代號與報到憑證庫
              </p>
              <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
                {trip.title}
              </h1>
            </div>

            <div className="shrink-0 rounded-sm border border-border bg-white px-3.5 py-2 text-left sm:text-right">
              <p className="font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
                PASSES
              </p>
              <p className="font-mono text-lg font-bold text-foreground tabular-nums">
                {tickets.length} 張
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
              旅伴共享 {sharedCount} 張 · 私人憑證 {privateCount} 張
            </span>
          </div>
        </div>

        <div className="boarding-perforation" />

        <div className="flex flex-wrap items-center justify-between gap-3 bg-white px-6 py-3 font-mono text-xs text-muted-foreground">
          <span>支援一鍵全屏出示訂位代號與向量 QR 碼</span>
          <span>私人憑證僅建立者本人可見</span>
        </div>
      </Card>

      <TripOfflineSyncBar
        userId={session.user.id}
        trip={trip}
        role={role}
        tickets={tickets}
      />

      <TripTicketsWorkspace overview={overview} />
    </main>
  );
}
