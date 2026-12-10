"use client";

import { useCallback, useEffect, useState } from "react";
import { CloudOff, History, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ActivityEntityType } from "@/db/schema";
import { useOnlineStatus } from "@/hooks/use-online-status";

interface ActivityLogEntry {
  id: string;
  tripId: string;
  actorUserId: string | null;
  actorName: string | null;
  actionType: string;
  entityType: ActivityEntityType;
  entitySummary: string;
  createdAt: string;
}

const ENTITY_TYPE_LABELS: Record<ActivityEntityType, string> = {
  trip: "旅程設定",
  item: "行程項目",
  ticket: "共用票證",
  expense: "團體分帳",
  settlement: "還款銷帳",
  packing: "共用清單",
  shopping: "團隊採購",
  member: "旅伴權限",
  share: "公開分享",
};

function formatTimestamp(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) {
    return "";
  }
  return d.toLocaleString("zh-HK", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

interface ActivityLogDrawerProps {
  tripId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ActivityLogDrawer({
  tripId,
  open,
  onOpenChange,
}: ActivityLogDrawerProps) {
  const isOnline = useOnlineStatus();
  const [logs, setLogs] = useState<ActivityLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [offlineDegraded, setOfflineDegraded] = useState(false);

  const loadLogs = useCallback(async () => {
    if (!isOnline) {
      setOfflineDegraded(true);
      setErrorMessage(null);
      return;
    }

    setIsLoading(true);
    setErrorMessage(null);
    setOfflineDegraded(false);
    try {
      const response = await fetch(
        `/api/trips/${encodeURIComponent(tripId)}/activity-logs?limit=50`,
        {
          method: "GET",
          cache: "no-store",
        },
      );
      const body = (await response.json()) as {
        ok?: boolean;
        message?: string;
        data?: { logs?: ActivityLogEntry[] };
      };
      if (!response.ok || !body.ok || !body.data?.logs) {
        setErrorMessage(body.message ?? "未能載入近期異動紀錄");
        return;
      }
      setLogs(body.data.logs);
    } catch {
      setOfflineDegraded(true);
      setErrorMessage(null);
    } finally {
      setIsLoading(false);
    }
  }, [tripId, isOnline]);

  useEffect(() => {
    if (open) {
      if (!isOnline) {
        setOfflineDegraded(true);
        setErrorMessage(null);
        return;
      }
      void loadLogs();
    }
  }, [open, isOnline, loadLogs]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-hidden p-0">
        <div className="border-b border-border bg-secondary/50 px-5 py-3">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="flex items-center gap-2 text-base">
              <History className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>旅程近期異動</span>
            </DialogTitle>
            <DialogDescription className="text-xs">
              僅顯示團隊共用操作摘要；私人憑證、個人清單及純個人記帳均不會寫入此紀錄。
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="flex items-center justify-between border-b border-border bg-card px-5 py-2">
          <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
            最近 {logs.length} 筆共用操作
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isLoading || !isOnline}
            onClick={() => void loadLogs()}
            className="h-7 bg-surface px-2.5 text-xs"
          >
            {isLoading ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>重新整理</span>
          </Button>
        </div>

        <div className="max-h-[58vh] space-y-2 overflow-y-auto bg-surface p-5">
          {!isOnline || offlineDegraded ? (
            <div
              role="status"
              data-testid="activity-log-offline-notice"
              className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-card px-3 py-2.5 text-xs text-muted-foreground"
            >
              <CloudOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {logs.length > 0
                  ? "離線模式（顯示最後快取之近期異動，恢復連線後可重新整理）"
                  : "離線模式（暫無即時異動日誌，請於恢復連線後重新整理）"}
              </span>
            </div>
          ) : null}

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          {!isLoading &&
          logs.length === 0 &&
          !errorMessage &&
          isOnline &&
          !offlineDegraded ? (
            <div className="rounded-sm border border-dashed border-border bg-card/60 px-4 py-8 text-center text-xs text-muted-foreground">
              目前尚無團隊異動紀錄。
            </div>
          ) : null}

          {logs.map((entry) => (
            <div
              key={entry.id}
              data-testid="activity-log-row"
              className="space-y-1.5 rounded-sm border border-border bg-card px-3.5 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                    {ENTITY_TYPE_LABELS[entry.entityType] ?? entry.entityType}
                  </span>
                  <span className="text-xs font-semibold text-foreground">
                    {entry.actorName ?? "旅程成員"}
                  </span>
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  {formatTimestamp(entry.createdAt)}
                </span>
              </div>
              <p className="break-words text-xs leading-relaxed text-foreground">
                {entry.entitySummary}
              </p>
            </div>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}
