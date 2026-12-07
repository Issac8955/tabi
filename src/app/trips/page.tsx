import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Calendar,
  Compass,
  MapPin,
  Settings,
  Ticket,
} from "lucide-react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { ActiveUserGuard } from "@/components/pwa/active-user-guard";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { CreateTripDialog } from "@/components/trips/create-trip-dialog";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { listUserTrips } from "@/services/trips";

export const dynamic = "force-dynamic";

export default async function TripsPage() {
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath("/trips");
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  const trips = await listUserTrips(session.user.id);

  return (
    <main className="tabi-page-enter mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8">
      <ActiveUserGuard userId={session.user.id} />
      {/* Boarding Pass Passenger Bar */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · MY TRIPS
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ThemeSwitcher compact />
            <CreateTripDialog />
            <SignOutButton />
          </div>
        </div>

        <div className="flex flex-col gap-2 bg-surface px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              PASSENGER
            </p>
            <h1 className="text-lg font-bold tracking-tight text-foreground">
              {session.user.name} 的行程本
            </h1>
          </div>
          <div className="text-left sm:text-right">
            <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              TOTAL TRIPS
            </p>
            <p className="font-mono text-base font-semibold text-foreground tabular-nums">
              {String(trips.length).padStart(2, "0")}
            </p>
          </div>
        </div>
      </Card>

      {/* Trips Grid / Empty State */}
      {trips.length === 0 ? (
        <Card className="overflow-hidden border-border bg-card">
          <div className="space-y-4 p-6">
            <div className="flex items-center gap-2 text-foreground">
              <Compass className="h-4 w-4" aria-hidden="true" />
              <h2 className="text-base font-semibold">尚未建立任何旅程</h2>
            </div>
            <p className="text-sm leading-relaxed text-muted-foreground">
              建立你的第一份登機證式行程本，設定出發與回程日期及目的地時區，系統會自動產生每日行程頁。
            </p>
          </div>
          <div className="boarding-perforation" />
          <div className="flex items-center justify-between bg-surface px-6 py-4">
            <span className="font-mono text-xs text-muted-foreground">
              READY FOR DEPARTURE
            </span>
            <CreateTripDialog />
          </div>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {trips.map((trip) => {
            const canEdit = trip.role === "owner" || trip.role === "editor";
            return (
              <Card
                key={trip.id}
                className="flex flex-col justify-between overflow-hidden border-border bg-card transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground/30 motion-reduce:transition-none motion-reduce:transform-none"
              >
                <div>
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/40 px-5 py-2.5">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5" aria-hidden="true" />
                      {trip.destination}
                    </span>
                    <TripRoleBadge role={trip.role} />
                  </div>

                  <div className="space-y-3 p-5">
                    <Link
                      href={`/trips/${trip.id}`}
                      className="block text-lg font-bold tracking-tight text-foreground hover:underline underline-offset-4"
                    >
                      {trip.title}
                    </Link>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-foreground">
                        <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                        {trip.startDate} → {trip.endDate}
                      </span>
                      <span className="font-mono tabular-nums">
                        {trip.dayCount} 天
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 font-mono text-[11px] text-muted-foreground tabular-nums">
                      <span>{trip.timezone}</span>
                      <span>·</span>
                      <span>{trip.baseCurrency}</span>
                      <span>·</span>
                      <span>
                        已排 {trip.scheduledCount} ／ 靈感 {trip.wishlistCount}
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <div className="boarding-perforation" />
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-surface px-5 py-3">
                    <div className="flex items-center gap-2">
                      <Button asChild size="sm">
                        <Link href={`/trips/${trip.id}`}>
                          <span>開啟行程本</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </Button>

                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="bg-surface"
                      >
                        <Link href={`/trips/${trip.id}/today`}>
                          <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>今日</span>
                        </Link>
                      </Button>
                    </div>

                    {canEdit ? (
                      <Button asChild variant="outline" size="sm" className="bg-surface">
                        <Link href={`/trips/${trip.id}/settings`}>
                          <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>設定</span>
                        </Link>
                      </Button>
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </main>
  );
}
