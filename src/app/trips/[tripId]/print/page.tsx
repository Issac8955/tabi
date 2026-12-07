import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Calendar, Download, MapPin, Ticket } from "lucide-react";
import { CategoryStamp } from "@/components/itinerary/category-stamp";
import { PrintToolbarButton } from "@/components/itinerary/print-toolbar-button";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { addDaysToIsoDate } from "@/lib/date";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { getTripItinerary, type ItineraryItemWithVotes } from "@/services/itinerary";

export const dynamic = "force-dynamic";

interface TripPrintPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripPrintPage({ params }: TripPrintPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/print`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let data;
  try {
    data = await getTripItinerary(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, days, items } = data;
  const itemsByDayId = new Map<string, ItineraryItemWithVotes[]>();
  for (const day of days) {
    itemsByDayId.set(day.id, []);
  }
  for (const item of items) {
    if (item.status === "scheduled" && item.tripDayId) {
      const list = itemsByDayId.get(item.tripDayId);
      if (list) {
        list.push(item);
      }
    }
  }

  const scheduledCount = Array.from(itemsByDayId.values()).reduce(
    (sum, list) => sum + list.length,
    0,
  );

  return (
    <main className="mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8 print:max-w-none print:px-0 print:py-0">
      {/* Screen-Only Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Button asChild variant="outline" size="sm" className="bg-surface">
          <Link href={`/trips/${trip.id}`}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回行程本</span>
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          <ThemeSwitcher compact />
          <Button asChild variant="outline" size="sm" className="bg-surface">
            <a href={`/api/trips/${trip.id}/export/ics`}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>下載 .ics 行事曆</span>
            </a>
          </Button>
          <PrintToolbarButton />
        </div>
      </div>

      {/* Boarding Pass Itinerary Sheet */}
      <Card className="overflow-hidden border-border bg-card print:border-foreground/30 print:bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3 print:bg-white">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · ITINERARY SHEET
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {days.length} 天 · {scheduledCount} 項已排程行程
          </span>
        </div>

        <div className="space-y-3 bg-surface p-6 print:bg-white">
          <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{trip.destination}</span>
          </div>
          <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
            {trip.title}
          </h1>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 font-mono text-xs text-muted-foreground tabular-nums">
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
              {trip.startDate} → {trip.endDate}
            </span>
            <span>{trip.timezone}</span>
            <span>{trip.baseCurrency}</span>
          </div>
        </div>
      </Card>

      {/* Day-by-Day Print Blocks */}
      <div className="space-y-5">
        {days.map((day) => {
          const dayItems = itemsByDayId.get(day.id) ?? [];
          const calendarDate = addDaysToIsoDate(
            trip.startDate,
            day.dayNumber - 1,
          );

          return (
            <section key={day.id} className="space-y-2">
              <div className="print-avoid-break rounded-md border border-border bg-surface print:bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-2 print:bg-white">
                  <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums">
                    <span className="font-semibold text-foreground">
                      DAY {String(day.dayNumber).padStart(2, "0")}
                    </span>
                    <span className="text-muted-foreground">{calendarDate}</span>
                    {day.title ? (
                      <span className="font-sans font-semibold text-foreground">
                        · {day.title}
                      </span>
                    ) : null}
                  </div>
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {dayItems.length} 項
                  </span>
                </div>

                {day.notes ? (
                  <p className="border-b border-dashed border-border px-4 py-2 text-xs text-muted-foreground">
                    {day.notes}
                  </p>
                ) : null}

                {dayItems.length === 0 ? (
                  <p className="px-4 py-3 text-xs text-muted-foreground">
                    此日尚未安排行程項目。
                  </p>
                ) : (
                  <div className="divide-y divide-dashed divide-border">
                    {dayItems.map((item) => {
                      const displayLocation =
                        item.locationName?.trim() ||
                        item.address?.trim() ||
                        null;

                      return (
                        <div
                          key={item.id}
                          className="print-avoid-break flex gap-3 px-4 py-3"
                        >
                          <div className="w-16 shrink-0 font-mono text-xs tabular-nums">
                            <span className="block font-semibold text-foreground">
                              {item.startTime || "彈性"}
                            </span>
                            {item.endTime ? (
                              <span className="block text-[11px] text-muted-foreground">
                                {item.endTime}
                              </span>
                            ) : null}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1 border-l border-dashed border-border pl-3">
                            <div className="flex flex-wrap items-center gap-2">
                              <CategoryStamp category={item.category} />
                              <span className="text-sm font-semibold text-foreground">
                                {item.title}
                              </span>
                            </div>

                            {displayLocation ? (
                              <p className="text-xs text-muted-foreground">
                                地點：{displayLocation}
                              </p>
                            ) : null}

                            {item.localAddress ? (
                              <p className="font-mono text-xs font-medium text-foreground">
                                當地地址：{item.localAddress}
                              </p>
                            ) : null}

                            {item.notes ? (
                              <p className="text-xs leading-relaxed text-muted-foreground">
                                備註：{item.notes}
                              </p>
                            ) : null}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </main>
  );
}
