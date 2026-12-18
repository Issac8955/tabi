"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { CloudOff, RefreshCw, Wifi } from "lucide-react";
import { toast } from "sonner";
import type { TripRole } from "@/db/schema";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { Button } from "@/components/ui/button";
import {
  buildOfflineExpensesSummary,
  clearClientOfflineState,
  formatOfflineSyncTime,
  getTripSnapshot,
  saveTripExpensesSnapshot,
  saveTripItinerarySnapshot,
  saveTripPackingSnapshot,
  saveTripTicketsSnapshot,
  type OfflineExpensesSummary,
} from "@/lib/offline-cache";
import type { TripExpensesOverview } from "@/services/expenses";
import type { ItineraryItemRecord, TripItineraryData } from "@/services/itinerary";
import type { PackingItemDetail, TripPackingOverview } from "@/services/packing";
import type { TicketDetail, TripTicketsOverview } from "@/services/tickets";
import type { TripDayRecord, TripRecord } from "@/services/trips";

interface TripOfflineSyncBarProps {
  userId: string;
  trip: TripRecord;
  role: TripRole;
  itinerary?: {
    days: TripDayRecord[];
    items: ItineraryItemRecord[];
  };
  tickets?: TicketDetail[];
  packingItems?: PackingItemDetail[];
  expensesSummary?: OfflineExpensesSummary;
}

export function TripOfflineSyncBar({
  userId,
  trip,
  role,
  itinerary,
  tickets,
  packingItems,
  expensesSummary,
}: TripOfflineSyncBarProps) {
  const isOnline = useOnlineStatus();
  const [syncedAt, setSyncedAt] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [isAutoSyncing, setIsAutoSyncing] = useState(true);
  const [syncedCounts, setSyncedCounts] = useState<{
    itinerary?: number;
    tickets?: number;
    packing?: number;
    expenses?: number;
  }>({});

  useEffect(() => {
    let cancelled = false;

    async function syncInitialSnapshot() {
      setIsAutoSyncing(true);
      try {
        if (itinerary) {
          const saved = await saveTripItinerarySnapshot({
            userId,
            trip,
            role,
            days: itinerary.days,
            items: itinerary.items,
          });
          if (!cancelled) {
            setSyncedAt(saved.syncedAt);
            setSyncedCounts((prev) => ({
              ...prev,
              itinerary: itinerary.items.length,
            }));
          }
          return;
        }

        if (tickets) {
          const saved = await saveTripTicketsSnapshot({
            userId,
            trip,
            role,
            tickets,
          });
          if (!cancelled) {
            setSyncedAt(saved.syncedAt);
            setSyncedCounts((prev) => ({
              ...prev,
              tickets: tickets.length,
            }));
          }
          return;
        }

        if (packingItems) {
          const saved = await saveTripPackingSnapshot({
            userId,
            trip,
            role,
            packingItems,
          });
          if (!cancelled) {
            setSyncedAt(saved.syncedAt);
            setSyncedCounts((prev) => ({
              ...prev,
              packing: packingItems.length,
            }));
          }
          return;
        }

        if (expensesSummary) {
          const saved = await saveTripExpensesSnapshot({
            userId,
            trip,
            role,
            expensesSummary,
          });
          if (!cancelled) {
            setSyncedAt(saved.syncedAt);
            setSyncedCounts((prev) => ({
              ...prev,
              expenses:
                expensesSummary.groupExpenseCount +
                expensesSummary.personalExpenseCount,
            }));
          }
          return;
        }

        const existing = await getTripSnapshot(userId, trip.id);
        if (!cancelled && existing) {
          setSyncedAt(existing.syncedAt);
        }
      } catch {
        // Ignore browser storage quota/private-mode errors
      } finally {
        if (!cancelled) {
          setIsAutoSyncing(false);
        }
      }
    }

    syncInitialSnapshot();
    return () => {
      cancelled = true;
    };
  }, [userId, trip, role, itinerary, tickets, packingItems, expensesSummary]);

  async function handleRefreshSnapshot() {
    if (!isOnline) {
      toast.error("目前為離線狀態，無法從伺服器更新快照。");
      return;
    }

    setIsSyncing(true);
    try {
      const [itemsRes, ticketsRes, packingRes, expensesRes] = await Promise.all([
        fetch(`/api/trips/${trip.id}/items`, { cache: "no-store" }),
        fetch(`/api/trips/${trip.id}/tickets`, { cache: "no-store" }),
        fetch(`/api/trips/${trip.id}/packing`, { cache: "no-store" }),
        fetch(`/api/trips/${trip.id}/expenses`, { cache: "no-store" }),
      ]);

      if (
        itemsRes.status === 401 ||
        ticketsRes.status === 401 ||
        packingRes.status === 401 ||
        expensesRes.status === 401
      ) {
        await clearClientOfflineState();
        toast.error("登入狀態已逾時，請重新登入。");
        const currentPath =
          typeof window !== "undefined"
            ? `${window.location.pathname}${window.location.search}`
            : `/trips/${trip.id}`;
        window.location.assign(`/?next=${encodeURIComponent(currentPath)}`);
        return;
      }

      const nowIso = new Date().toISOString();
      let updated = false;

      if (itemsRes.ok) {
        const payload = (await itemsRes.json()) as {
          ok?: boolean;
          data?: TripItineraryData;
        };
        if (payload.ok && payload.data) {
          const data = payload.data;
          const saved = await saveTripItinerarySnapshot({
            userId,
            trip: data.trip,
            role: data.role,
            days: data.days,
            items: data.items,
            syncedAt: nowIso,
          });
          setSyncedAt(saved.syncedAt);
          setSyncedCounts((prev) => ({
            ...prev,
            itinerary: data.items.length,
          }));
          updated = true;
        }
      }

      if (ticketsRes.ok) {
        const payload = (await ticketsRes.json()) as {
          ok?: boolean;
          data?: TripTicketsOverview;
        };
        if (payload.ok && payload.data) {
          const data = payload.data;
          const saved = await saveTripTicketsSnapshot({
            userId,
            trip: data.trip,
            role: data.role,
            tickets: data.tickets,
            syncedAt: nowIso,
          });
          setSyncedAt(saved.syncedAt);
          setSyncedCounts((prev) => ({
            ...prev,
            tickets: data.tickets.length,
          }));
          updated = true;
        }
      }

      if (packingRes.ok) {
        const payload = (await packingRes.json()) as {
          ok?: boolean;
          data?: TripPackingOverview;
        };
        if (payload.ok && payload.data) {
          const data = payload.data;
          const saved = await saveTripPackingSnapshot({
            userId,
            trip: data.trip,
            role: data.role,
            packingItems: data.items,
            syncedAt: nowIso,
          });
          setSyncedAt(saved.syncedAt);
          setSyncedCounts((prev) => ({
            ...prev,
            packing: data.items.length,
          }));
          updated = true;
        }
      }

      if (expensesRes.ok) {
        const payload = (await expensesRes.json()) as {
          ok?: boolean;
          data?: TripExpensesOverview;
        };
        if (payload.ok && payload.data) {
          const nextSummary = buildOfflineExpensesSummary(payload.data);
          const saved = await saveTripExpensesSnapshot({
            userId,
            trip: payload.data.trip,
            role: payload.data.role,
            expensesSummary: nextSummary,
            syncedAt: nowIso,
          });
          setSyncedAt(saved.syncedAt);
          setSyncedCounts((prev) => ({
            ...prev,
            expenses:
              nextSummary.groupExpenseCount + nextSummary.personalExpenseCount,
          }));
          updated = true;
        }
      }

      if (updated) {
        toast.success("已更新行程、票證、準備清單與分帳摘要離線快照");
      } else {
        toast.error("更新離線快照失敗，請稍後再試。");
      }
    } catch {
      toast.error("連線異常，無法更新離線快照。");
    } finally {
      setIsSyncing(false);
    }
  }

  const formattedSync = syncedAt ? formatOfflineSyncTime(syncedAt) : "同步中";

  if (!isOnline) {
    return (
      <div
        role="status"
        style={{
          borderColor: "color-mix(in srgb, var(--stamp-food) 40%, transparent)",
          backgroundColor: "color-mix(in srgb, var(--stamp-food) 10%, transparent)",
        }}
        className="flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-2.5 text-xs text-foreground"
      >
        <div className="flex min-w-0 items-center gap-2">
          <CloudOff
            className="h-4 w-4 shrink-0 text-[color:var(--stamp-food)]"
            aria-hidden="true"
          />
          <span className="font-mono font-medium tabular-nums">
            離線模式・最後同步：{formattedSync}
          </span>
          <span className="hidden text-muted-foreground sm:inline">
            · 已停用新增、編輯與排序操作
          </span>
        </div>

        <Button
          asChild
          variant="outline"
          size="sm"
          className="h-7 shrink-0 bg-surface px-2.5 text-xs"
        >
          <Link href="/offline">開啟離線檢視本</Link>
        </Button>
      </div>
    );
  }

  return (
    <div
      data-testid="trip-offline-sync-bar"
      data-sync-state={syncedAt && !isAutoSyncing && !isSyncing ? "saved" : "syncing"}
      data-itinerary-count={syncedCounts.itinerary}
      data-tickets-count={syncedCounts.tickets}
      data-packing-count={syncedCounts.packing}
      data-expenses-count={syncedCounts.expenses}
      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-4 py-2 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 items-center gap-2">
        <Wifi
          className="h-3.5 w-3.5 shrink-0 text-[color:var(--stamp-lodging)]"
          aria-hidden="true"
        />
        <span className="font-mono tabular-nums">
          離線快照已保存・最後同步：{formattedSync}
        </span>
      </div>

      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={isSyncing}
        onClick={handleRefreshSnapshot}
        className="h-7 shrink-0 gap-1.5 bg-surface px-2.5 text-xs text-foreground"
      >
        <RefreshCw
          className={isSyncing ? "h-3 w-3 animate-spin" : "h-3 w-3"}
          aria-hidden="true"
        />
        <span>{isSyncing ? "同步中..." : "更新離線快照"}</span>
      </Button>
    </div>
  );
}
