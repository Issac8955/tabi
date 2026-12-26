"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCheck,
  CloudOff,
  Loader2,
  Settings,
} from "lucide-react";
import { NotificationPreferencesPanel } from "@/components/notifications/notification-preferences-panel";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  sanitizeTargetPath,
  type NotificationType,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";

export interface NotificationItem {
  id: string;
  tripId: string | null;
  actorUserId: string | null;
  type: NotificationType;
  title: string;
  body: string;
  targetPath: string;
  readAt: string | null;
  createdAt: string;
}

const NOTIFICATION_TYPE_META: Record<
  NotificationType,
  { label: string; cssVar: string }
> = {
  itinerary_updated: { label: "行程", cssVar: "--stamp-flight" },
  expense_added: { label: "支出", cssVar: "--stamp-food" },
  comment_mention: { label: "提及", cssVar: "--stamp-shopping" },
  task_assigned: { label: "任務", cssVar: "--stamp-lodging" },
  poll_created: { label: "投票", cssVar: "--stamp-attraction" },
  poll_promoted: { label: "投票", cssVar: "--stamp-transit" },
};

function formatNotificationTime(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const diffMs = Date.now() - date.getTime();
  if (diffMs >= 0 && diffMs < 60_000) {
    return "剛剛";
  }
  if (diffMs >= 60_000 && diffMs < 3_600_000) {
    return `${Math.floor(diffMs / 60_000)} 分鐘前`;
  }
  if (diffMs >= 3_600_000 && diffMs < 86_400_000) {
    return `${Math.floor(diffMs / 3_600_000)} 小時前`;
  }

  return date.toLocaleString("zh-HK", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

interface NotificationDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notifications: NotificationItem[];
  unreadCount: number;
  hasMore: boolean;
  isLoading: boolean;
  isLoadingMore: boolean;
  isMarkingAll: boolean;
  isOnline: boolean;
  offlineDegraded: boolean;
  errorMessage: string | null;
  onMarkRead: (notificationId: string) => Promise<void>;
  onMarkAllRead: () => Promise<void>;
  onLoadMore: () => Promise<void>;
}

export function NotificationDrawer({
  open,
  onOpenChange,
  notifications,
  unreadCount,
  hasMore,
  isLoading,
  isLoadingMore,
  isMarkingAll,
  isOnline,
  offlineDegraded,
  errorMessage,
  onMarkRead,
  onMarkAllRead,
  onLoadMore,
}: NotificationDrawerProps) {
  const router = useRouter();
  const [view, setView] = useState<"list" | "settings">("list");

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen) {
      setView("list");
    }
    onOpenChange(nextOpen);
  }

  async function handleNotificationClick(item: NotificationItem) {
    const safePath = sanitizeTargetPath(item.targetPath, "/trips");
    if (!item.readAt) {
      await onMarkRead(item.id);
    }
    onOpenChange(false);
    router.push(safePath);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        data-testid="notification-drawer"
        className="fixed inset-y-0 left-auto right-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-full translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 border-l border-border bg-card p-0 sm:max-w-md"
      >
        {/* Boarding-pass Drawer Header */}
        <div className="border-b border-border bg-secondary/50 px-4 py-3 pr-12">
          <DialogHeader className="space-y-1 text-left">
            <DialogTitle className="flex items-center gap-2 text-base font-semibold text-foreground">
              <Bell className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>通知中心</span>
              {unreadCount > 0 ? (
                <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-foreground">
                  {unreadCount > 99 ? "99+" : unreadCount} 未讀
                </span>
              ) : null}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              行程異動、共用分帳、留言提及與投票提醒。
            </DialogDescription>
          </DialogHeader>
        </div>

        {/* Mode Switcher & Bulk Action Row */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-border bg-card px-4 py-2">
          <div
            role="tablist"
            aria-label="通知中心檢視切換"
            className="inline-flex items-center rounded-md border border-border bg-secondary/70 p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={view === "list"}
              data-testid="notification-list-tab"
              onClick={() => setView("list")}
              className={cn(
                "inline-flex min-h-[44px] items-center gap-1.5 rounded-sm px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                view === "list"
                  ? "bg-surface font-semibold text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <span>通知清單</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={view === "settings"}
              aria-label="通知設定"
              data-testid="notification-settings-toggle"
              onClick={() =>
                setView((prev) => (prev === "settings" ? "list" : "settings"))
              }
              className={cn(
                "inline-flex min-h-[44px] min-w-[44px] items-center justify-center gap-1.5 rounded-sm px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                view === "settings"
                  ? "bg-surface font-semibold text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Settings className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>通知設定</span>
            </button>
          </div>

          {view === "list" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="mark-all-read-button"
              disabled={unreadCount === 0 || isMarkingAll || !isOnline}
              onClick={() => void onMarkAllRead()}
              className="min-h-[44px] bg-surface px-3 text-xs"
            >
              {isMarkingAll ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>全部標為已讀</span>
            </Button>
          ) : null}
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto overflow-x-hidden bg-surface p-4">
          {view === "settings" ? (
            <NotificationPreferencesPanel />
          ) : (
            <div className="space-y-2.5">
              {!isOnline || offlineDegraded ? (
                <div
                  role="status"
                  data-testid="notification-offline-notice"
                  className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-card px-3 py-2.5 text-xs text-muted-foreground"
                >
                  <CloudOff
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    目前處於離線模式，恢復連線後將自動更新最新通知。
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

              {isLoading && notifications.length === 0 ? (
                <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>載入通知中…</span>
                </div>
              ) : null}

              {!isLoading &&
              notifications.length === 0 &&
              !errorMessage &&
              isOnline &&
              !offlineDegraded ? (
                <div
                  data-testid="notification-empty-state"
                  className="rounded-md border border-dashed border-border bg-card/70 px-4 py-10 text-center"
                >
                  <p className="text-sm font-medium text-foreground">
                    目前沒有通知
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    行程更新、共用分帳、留言提及與投票提醒會顯示於此。
                  </p>
                </div>
              ) : null}

              {notifications.map((item) => {
                const isUnread = item.readAt === null;
                const typeMeta = NOTIFICATION_TYPE_META[item.type] ?? {
                  label: "通知",
                  cssVar: "--stamp-other",
                };

                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid="notification-item"
                    data-notification-id={item.id}
                    data-unread={isUnread ? "true" : "false"}
                    onClick={() => void handleNotificationClick(item)}
                    className={cn(
                      "block min-h-[44px] w-full rounded-md border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      isUnread
                        ? "border-border bg-card hover:bg-accent/60"
                        : "border-border/70 bg-surface hover:bg-card/70",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {isUnread ? (
                          <span
                            data-testid="notification-unread-dot"
                            aria-label="未讀"
                            className="h-2 w-2 shrink-0 rounded-full bg-destructive"
                          />
                        ) : null}
                        <span
                          className="inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                          style={{
                            color: `var(${typeMeta.cssVar})`,
                            borderColor: `color-mix(in srgb, var(${typeMeta.cssVar}) 42%, var(--border))`,
                            backgroundColor: `color-mix(in srgb, var(${typeMeta.cssVar}) 14%, transparent)`,
                          }}
                        >
                          {typeMeta.label}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                        {formatNotificationTime(item.createdAt)}
                      </span>
                    </div>

                    <p
                      className={cn(
                        "mt-1.5 break-words text-sm leading-snug",
                        isUnread
                          ? "font-semibold text-foreground"
                          : "font-medium text-muted-foreground",
                      )}
                    >
                      {item.title}
                    </p>

                    {item.body ? (
                      <p className="mt-1 break-words text-xs leading-relaxed text-muted-foreground">
                        {item.body}
                      </p>
                    ) : null}
                  </button>
                );
              })}

              {hasMore ? (
                <Button
                  type="button"
                  variant="outline"
                  data-testid="notification-load-more-button"
                  disabled={isLoadingMore || !isOnline}
                  onClick={() => void onLoadMore()}
                  className="min-h-[44px] w-full bg-card text-xs"
                >
                  {isLoadingMore ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>載入更多通知</span>
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
