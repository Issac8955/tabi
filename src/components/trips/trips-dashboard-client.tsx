"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Archive,
  ArrowRight,
  Calendar,
  Compass,
  MapPin,
  PlaneTakeoff,
  Search,
  Settings,
} from "lucide-react";
import { CloneTripDialog } from "@/components/trips/clone-trip-dialog";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  groupAndFilterTrips,
  type TripDashboardEntry,
} from "@/lib/trips-dashboard";
import { cn } from "@/lib/utils";
import type { TripSummary } from "@/services/trips";

interface TripsDashboardClientProps {
  trips: TripSummary[];
}

function TripDashboardCard({ trip }: { trip: TripDashboardEntry<TripSummary> }) {
  const isArchivedLocked = Boolean(trip.archivedAt);
  const canEdit =
    !isArchivedLocked && (trip.role === "owner" || trip.role === "editor");

  return (
    <Card
      data-testid={`trip-card-${trip.id}`}
      className="flex flex-col justify-between overflow-hidden border-border bg-card transition-[transform,border-color] duration-200 ease-out hover:-translate-y-0.5 hover:border-foreground/30 motion-reduce:transform-none motion-reduce:transition-none"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-5 py-2.5">
          <span className="inline-flex min-w-0 items-center gap-1.5 font-mono text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="truncate">{trip.destination}</span>
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            {trip.bucket === "ongoing" ? (
              <span
                data-testid="trip-ongoing-badge"
                style={{
                  color: "var(--stamp-lodging)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-lodging) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-lodging) 14%, transparent)",
                }}
                className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
              >
                旅途中
              </span>
            ) : null}

            {trip.bucket === "upcoming" ? (
              <span
                data-testid="trip-countdown-badge"
                style={{
                  color: "var(--stamp-flight)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-flight) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-flight) 12%, transparent)",
                }}
                className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
              >
                D-{trip.daysUntilStart}
              </span>
            ) : null}

            {isArchivedLocked ? (
              <span
                data-testid="trip-frozen-badge"
                style={{
                  color: "var(--stamp-transit)",
                  borderColor:
                    "color-mix(in srgb, var(--stamp-transit) 55%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-transit) 10%, transparent)",
                }}
                className="rounded-sm border-2 border-double px-1.5 py-0.5 font-mono text-[10px] font-semibold"
              >
                ARCHIVED · 唯讀
              </span>
            ) : trip.bucket === "archived" ? (
              <span
                data-testid="trip-archived-badge"
                className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground"
              >
                已結束
              </span>
            ) : null}

            <TripRoleBadge role={trip.role} />
          </div>
        </div>

        <div className="space-y-3 p-5">
          <Link
            href={`/trips/${trip.id}`}
            className="block break-words text-lg font-bold tracking-tight text-foreground underline-offset-4 hover:underline"
          >
            {trip.title}
          </Link>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-mono text-foreground tabular-nums">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              {trip.startDate} → {trip.endDate}
            </span>
            <span className="font-mono tabular-nums">{trip.dayCount} 天</span>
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

            <Button asChild variant="outline" size="sm" className="bg-surface">
              <Link href={`/trips/${trip.id}/today`}>
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                <span>今日</span>
              </Link>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <CloneTripDialog
              sourceTripId={trip.id}
              sourceTitle={trip.title}
              dayCount={trip.dayCount}
            />
            {canEdit || trip.role === "owner" ? (
              <Button asChild variant="outline" size="sm" className="bg-surface">
                <Link href={`/trips/${trip.id}/settings`}>
                  <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{isArchivedLocked ? "檢視／解鎖" : "設定"}</span>
                </Link>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function TripsDashboardClient({ trips }: TripsDashboardClientProps) {
  const [selectedYear, setSelectedYear] = useState<string>("all");
  const [viewSection, setViewSection] = useState<
    "all" | "active" | "archived"
  >("all");
  const [query, setQuery] = useState<string>("");

  const grouped = useMemo(
    () =>
      groupAndFilterTrips(trips, {
        year: selectedYear,
        query,
      }),
    [trips, selectedYear, query],
  );

  const showOngoing =
    viewSection !== "archived" && grouped.ongoing.length > 0;
  const showUpcoming =
    viewSection !== "archived" && grouped.upcoming.length > 0;
  const showArchived =
    viewSection !== "active" && grouped.archived.length > 0;
  const visibleCount =
    (showOngoing ? grouped.ongoing.length : 0) +
    (showUpcoming ? grouped.upcoming.length : 0) +
    (showArchived ? grouped.archived.length : 0);

  return (
    <div className="space-y-6">
      {/* View Switcher + Year Filter Chips + Keyword Search Bar */}
      <div className="space-y-3 rounded-md border border-border bg-card p-3.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { key: "all", label: "全部旅程" },
              { key: "active", label: "進行中與規劃中" },
              { key: "archived", label: "已歸檔回憶冊" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              data-testid={`trips-view-${tab.key}`}
              onClick={() => setViewSection(tab.key)}
              className={cn(
                "rounded-sm border px-2.5 py-1 font-mono text-xs transition-colors",
                viewSection === tab.key
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="year-chip-all"
              onClick={() => setSelectedYear("all")}
              className={cn(
                "rounded-sm border px-2.5 py-1 font-mono text-xs transition-colors",
                selectedYear === "all"
                  ? "border-foreground bg-foreground text-background"
                  : "border-border bg-surface text-muted-foreground hover:text-foreground",
              )}
            >
              全部年份（{trips.length}）
            </button>

            {grouped.availableYears.map((year) => (
              <button
                key={year}
                type="button"
                data-testid={`year-chip-${year}`}
                onClick={() => setSelectedYear(year)}
                className={cn(
                  "rounded-sm border px-2.5 py-1 font-mono text-xs tabular-nums transition-colors",
                  selectedYear === year
                    ? "border-foreground bg-foreground text-background"
                    : "border-border bg-surface text-muted-foreground hover:text-foreground",
                )}
              >
                {year}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              type="search"
              data-testid="trips-search-input"
              aria-label="篩選旅程名稱或目的地"
              placeholder="篩選旅程名稱或目的地…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-8 bg-surface pl-8 text-xs"
            />
          </div>
        </div>
      </div>

      {visibleCount === 0 ? (
        <Card className="border-dashed border-border bg-card p-6 text-center text-xs text-muted-foreground">
          沒有符合目前分類、年份或關鍵字篩選條件的旅程。
        </Card>
      ) : null}

      {/* 1. Ongoing Trips */}
      {showOngoing ? (
        <section
          data-testid="trips-section-ongoing"
          className="space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
              <Compass className="h-4 w-4 text-[color:var(--stamp-lodging)]" aria-hidden="true" />
              <span>進行中旅程 · ONGOING</span>
            </h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {grouped.ongoing.length} 筆
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {grouped.ongoing.map((trip) => (
              <TripDashboardCard key={trip.id} trip={trip} />
            ))}
          </div>
        </section>
      ) : null}

      {/* 2. Upcoming Trips */}
      {showUpcoming ? (
        <section
          data-testid="trips-section-upcoming"
          className="space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
              <PlaneTakeoff className="h-4 w-4 text-[color:var(--stamp-flight)]" aria-hidden="true" />
              <span>即將出發 · UPCOMING</span>
            </h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {grouped.upcoming.length} 筆
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {grouped.upcoming.map((trip) => (
              <TripDashboardCard key={trip.id} trip={trip} />
            ))}
          </div>
        </section>
      ) : null}

      {/* 3. Archived Trips */}
      {showArchived ? (
        <section
          data-testid="trips-section-archived"
          className="space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              <Archive className="h-4 w-4" aria-hidden="true" />
              <span>已歸檔回憶冊 · ARCHIVED</span>
            </h2>
            <span className="font-mono text-xs text-muted-foreground tabular-nums">
              {grouped.archived.length} 筆
            </span>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {grouped.archived.map((trip) => (
              <TripDashboardCard key={trip.id} trip={trip} />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
