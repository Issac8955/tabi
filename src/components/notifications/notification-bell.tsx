"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { toast } from "sonner";
import {
  NotificationDrawer,
  type NotificationItem,
} from "@/components/notifications/notification-drawer";
import { Button } from "@/components/ui/button";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { cn } from "@/lib/utils";

const PAGE_SIZE = 20;

interface NotificationsListData {
  notifications: NotificationItem[];
  unreadCount: number;
  hasMore: boolean;
}

interface ApiEnvelope<T> {
  ok?: boolean;
  data?: T;
  message?: string;
}

function unwrapPayload<T>(
  raw: unknown,
): { ok: true; data: T } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, message: "無法解析伺服器回應" };
  }
  const envelope = raw as ApiEnvelope<T> & T;
  if (envelope.ok === false) {
    return { ok: false, message: envelope.message ?? "操作失敗，請稍後再試" };
  }
  const data = (envelope.data ?? envelope) as T;
  return { ok: true, data };
}

export function NotificationBell({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const isOnline = useOnlineStatus();
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [offlineDegraded, setOfflineDegraded] = useState(false);

  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchNotifications = useCallback(
    async (options?: { offset?: number; append?: boolean; silent?: boolean }) => {
      const offset = options?.offset ?? 0;
      const append = options?.append ?? false;
      const silent = options?.silent ?? false;

      if (!isOnline) {
        if (mountedRef.current) {
          setOfflineDegraded(true);
        }
        return;
      }

      if (append) {
        setIsLoadingMore(true);
      } else if (!silent) {
        setIsLoading(true);
      }

      try {
        const response = await fetch(
          `/api/notifications?limit=${PAGE_SIZE}&offset=${offset}`,
          {
            method: "GET",
            cache: "no-store",
          },
        );
        const raw = (await response.json().catch(() => null)) as unknown;
        if (!mountedRef.current) {
          return;
        }

        const parsed = unwrapPayload<NotificationsListData>(raw);
        if (!response.ok || !parsed.ok || !Array.isArray(parsed.data.notifications)) {
          if (!silent) {
            setErrorMessage(
              parsed.ok ? "無法載入通知清單" : parsed.message,
            );
          }
          return;
        }

        const list = parsed.data.notifications;
        setNotifications((prev) => {
          if (!append) {
            return list;
          }
          const existingIds = new Set(prev.map((item) => item.id));
          const merged = [...prev];
          for (const item of list) {
            if (!existingIds.has(item.id)) {
              merged.push(item);
            }
          }
          return merged;
        });
        setUnreadCount(
          typeof parsed.data.unreadCount === "number"
            ? parsed.data.unreadCount
            : 0,
        );
        setHasMore(Boolean(parsed.data.hasMore));
        setErrorMessage(null);
        setOfflineDegraded(false);
      } catch {
        if (mountedRef.current) {
          setOfflineDegraded(true);
        }
      } finally {
        if (mountedRef.current) {
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [isOnline],
  );

  // Initial mount fetch
  useEffect(() => {
    void fetchNotifications({ offset: 0, append: false, silent: true });
  }, [fetchNotifications]);

  // Refresh when window regains focus or page becomes visible
  useEffect(() => {
    function handleFocus() {
      void fetchNotifications({ offset: 0, append: false, silent: true });
    }

    function handleVisibilityChange() {
      if (document.visibilityState === "visible") {
        void fetchNotifications({ offset: 0, append: false, silent: true });
      }
    }

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchNotifications]);

  // Refresh whenever drawer opens
  useEffect(() => {
    if (open) {
      void fetchNotifications({ offset: 0, append: false, silent: false });
    }
  }, [open, fetchNotifications]);

  const handleMarkRead = useCallback(async (notificationId: string) => {
    const nowIso = new Date().toISOString();
    setNotifications((prev) =>
      prev.map((item) =>
        item.id === notificationId && !item.readAt
          ? { ...item, readAt: nowIso }
          : item,
      ),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    try {
      const response = await fetch(
        `/api/notifications/${encodeURIComponent(notificationId)}/read`,
        { method: "PATCH" },
      );
      const raw = (await response.json().catch(() => null)) as unknown;
      if (!mountedRef.current) {
        return;
      }
      const parsed = unwrapPayload<{
        notification?: NotificationItem;
        unreadCount?: number;
      }>(raw);
      if (response.ok && parsed.ok) {
        if (typeof parsed.data.unreadCount === "number") {
          setUnreadCount(parsed.data.unreadCount);
        }
        if (parsed.data.notification) {
          const updated = parsed.data.notification;
          setNotifications((prev) =>
            prev.map((item) => (item.id === updated.id ? updated : item)),
          );
        }
      }
    } catch {
      // Non-fatal: navigation still proceeds cleanly
    }
  }, []);

  const handleMarkAllRead = useCallback(async () => {
    if (isMarkingAll || unreadCount === 0) {
      return;
    }

    setIsMarkingAll(true);
    try {
      const response = await fetch("/api/notifications/read-all", {
        method: "POST",
      });
      const raw = (await response.json().catch(() => null)) as unknown;
      if (!mountedRef.current) {
        return;
      }
      const parsed = unwrapPayload<{ updatedCount?: number; unreadCount?: number }>(
        raw,
      );
      if (!response.ok || !parsed.ok) {
        toast.error(parsed.ok ? "未能標記全部已讀" : parsed.message);
        return;
      }

      const nowIso = new Date().toISOString();
      setNotifications((prev) =>
        prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })),
      );
      setUnreadCount(0);
      toast.success("已將全部通知標為已讀");
    } catch {
      toast.error("網路連線異常，未能標記全部已讀");
    } finally {
      if (mountedRef.current) {
        setIsMarkingAll(false);
      }
    }
  }, [isMarkingAll, unreadCount]);

  const handleLoadMore = useCallback(async () => {
    if (isLoadingMore || !hasMore) {
      return;
    }
    await fetchNotifications({
      offset: notifications.length,
      append: true,
      silent: true,
    });
  }, [fetchNotifications, hasMore, isLoadingMore, notifications.length]);

  const badgeLabel = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label="通知中心"
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid="notification-bell-button"
        onClick={() => setOpen(true)}
        className={cn(
          "relative shrink-0 bg-surface p-0 [&_svg]:size-3.5 after:absolute after:content-[''] md:after:hidden",
          compact
            ? "h-7 w-7 after:-inset-[9px]"
            : "h-8 w-8 after:-inset-[7px]",
          className,
        )}
      >
        <Bell className="h-3.5 w-3.5" aria-hidden="true" />
        {unreadCount > 0 ? (
          <span
            data-testid="notification-unread-badge"
            className="pointer-events-none absolute -right-1.5 -top-1.5 z-10 inline-flex min-h-[16px] min-w-[16px] items-center justify-center rounded-sm bg-destructive px-1 font-mono text-[10px] font-semibold leading-none tabular-nums text-destructive-foreground ring-1 ring-card"
          >
            {badgeLabel}
          </span>
        ) : null}
      </Button>

      <NotificationDrawer
        open={open}
        onOpenChange={setOpen}
        notifications={notifications}
        unreadCount={unreadCount}
        hasMore={hasMore}
        isLoading={isLoading}
        isLoadingMore={isLoadingMore}
        isMarkingAll={isMarkingAll}
        isOnline={isOnline}
        offlineDegraded={offlineDegraded}
        errorMessage={errorMessage}
        onMarkRead={handleMarkRead}
        onMarkAllRead={handleMarkAllRead}
        onLoadMore={handleLoadMore}
      />
    </>
  );
}
