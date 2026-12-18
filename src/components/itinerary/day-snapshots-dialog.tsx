"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Camera,
  History,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { DAY_SNAPSHOT_MAX_RETENTION } from "@/lib/day-snapshots";
import type {
  DaySnapshotDetail,
  RestoreDaySnapshotResult,
} from "@/services/day-snapshots";
import type { TripDayRecord } from "@/services/trips";

interface DaySnapshotsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  day: TripDayRecord | null;
  canEdit: boolean;
  isOffline: boolean;
  onRestored?: (result: RestoreDaySnapshotResult) => void;
}

export function DaySnapshotsDialog({
  open,
  onOpenChange,
  tripId,
  day,
  canEdit,
  isOffline,
  onRestored,
}: DaySnapshotsDialogProps) {
  const router = useRouter();
  const [snapshots, setSnapshots] = useState<DaySnapshotDetail[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [label, setLabel] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [busySnapshotId, setBusySnapshotId] = useState<string | null>(null);
  const [confirmRestoreId, setConfirmRestoreId] = useState<string | null>(null);

  const fetchSnapshots = useCallback(
    async (targetDayId: string, signal?: AbortSignal) => {
      setIsLoading(true);
      try {
        const res = await fetch(
          `/api/trips/${tripId}/days/${targetDayId}/snapshots`,
          { signal },
        );
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { snapshots: DaySnapshotDetail[] };
          message?: string;
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.message ?? "載入單日快照失敗");
        }
        setSnapshots(json.data.snapshots);
      } catch (err: unknown) {
        if (signal?.aborted) return;
        const message =
          err instanceof Error ? err.message : "載入單日快照失敗";
        toast.error(message);
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [tripId],
  );

  const dayId = day?.id ?? null;

  useEffect(() => {
    if (!open || !dayId) {
      return;
    }
    const controller = new AbortController();
    setLabel("");
    setConfirmRestoreId(null);
    void fetchSnapshots(dayId, controller.signal);
    return () => controller.abort();
  }, [open, dayId, fetchSnapshots]);

  async function handleSaveSnapshot(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!day || !canEdit || isOffline) return;

    setIsSaving(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/days/${day.id}/snapshots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          label: label.trim() || null,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { snapshot: DaySnapshotDetail };
        message?: string;
      };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "儲存單日快照失敗");
        return;
      }

      setLabel("");
      toast.success(`已儲存 Day ${day.dayNumber} 行程快照`);
      await fetchSnapshots(day.id);
      router.refresh();
    } catch {
      toast.error("儲存單日快照時發生異常");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRestoreSnapshot(snapshotId: string) {
    if (!day || !canEdit || isOffline) return;
    setBusySnapshotId(snapshotId);
    try {
      const res = await fetch(
        `/api/trips/${tripId}/days/${day.id}/snapshots/${snapshotId}/restore`,
        {
          method: "POST",
        },
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: RestoreDaySnapshotResult;
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "還原單日快照失敗");
        return;
      }

      const result = json.data;
      if (result.movedToPlanBItems.length > 0) {
        toast.success(
          `已還原 Day ${result.dayNumber} 快照；${result.movedToPlanBItems.length} 項新景點已安全移至 Plan B 保留，帳目與筆記零遺失`,
        );
      } else {
        toast.success(`已還原 Day ${result.dayNumber} 行程快照`);
      }

      setConfirmRestoreId(null);
      onRestored?.(result);
      onOpenChange(false);
      if (!onRestored) {
        router.refresh();
      }
    } catch {
      toast.error("還原單日快照時發生異常");
    } finally {
      setBusySnapshotId(null);
    }
  }

  async function handleDeleteSnapshot(snapshotId: string) {
    if (!day || !canEdit || isOffline) return;
    setBusySnapshotId(snapshotId);
    try {
      const res = await fetch(
        `/api/trips/${tripId}/days/${day.id}/snapshots/${snapshotId}`,
        {
          method: "DELETE",
        },
      );
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "刪除單日快照失敗");
        return;
      }
      setSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
      toast.success("已刪除快照紀錄");
      router.refresh();
    } catch {
      toast.error("刪除快照時發生異常");
    } finally {
      setBusySnapshotId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="day-snapshots-dialog"
        className="max-h-[90vh] overflow-y-auto bg-card sm:max-w-xl"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="h-4 w-4" aria-hidden="true" />
            <span>
              {day
                ? `DAY ${String(day.dayNumber).padStart(2, "0")} 版本快照（最多 ${DAY_SNAPSHOT_MAX_RETENTION} 份）`
                : "單日版本快照"}
            </span>
          </DialogTitle>
          <DialogDescription>
            還原舊版本時，之後新增的排程景點將自動移至當日 Plan B 抽屜保留，絕不刪除已關聯的分帳支出、筆記或留言。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {canEdit && !isOffline && day ? (
            <form
              onSubmit={handleSaveSnapshot}
              className="flex flex-wrap items-center gap-2 rounded-md border border-dashed border-border bg-surface p-3"
            >
              <Input
                type="text"
                maxLength={120}
                data-testid="snapshot-label-input"
                disabled={isSaving}
                placeholder="快照備註（例：調整下午美術館前）"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="min-h-[44px] min-w-[180px] flex-1 bg-card text-sm"
              />
              <Button
                type="submit"
                size="sm"
                disabled={isSaving}
                data-testid="snapshot-save-btn"
                className="min-h-[44px] gap-1.5 px-3"
              >
                {isSaving ? (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                ) : (
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>儲存目前快照</span>
              </Button>
            </form>
          ) : null}

          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 font-mono text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>讀取快照與差異中…</span>
            </div>
          ) : snapshots.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-surface px-4 py-6 text-center text-xs text-muted-foreground">
              此日尚無已保存快照。大改這天時間軸前，可先存一份版本快照隨時安全還原。
            </div>
          ) : (
            <div className="space-y-3">
              {snapshots.map((snap) => {
                const isBusy = busySnapshotId === snap.id;
                const isConfirming = confirmRestoreId === snap.id;
                const moveCount = snap.diff.itemsToMoveToPlanB.length;
                const recreateCount = snap.diff.itemsToRecreate.length;

                return (
                  <div
                    key={snap.id}
                    data-testid={`snapshot-card-${snap.id}`}
                    className="space-y-2.5 rounded-md border border-border bg-surface p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {snap.label || "未命名快照"}
                          </span>
                          <span className="rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums">
                            {snap.itemCount} 站
                          </span>
                        </div>
                        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          {snap.createdByName} ·{" "}
                          {new Date(snap.createdAt).toLocaleString("zh-TW", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </p>
                      </div>

                      {canEdit && !isOffline ? (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            type="button"
                            variant={isConfirming ? "default" : "outline"}
                            size="sm"
                            disabled={isBusy}
                            data-testid={`snapshot-restore-btn-${snap.id}`}
                            onClick={() => {
                              if (isConfirming) {
                                void handleRestoreSnapshot(snap.id);
                              } else {
                                setConfirmRestoreId(snap.id);
                              }
                            }}
                            className="min-h-[44px] gap-1.5 bg-card px-3 text-xs text-foreground"
                            style={
                              isConfirming
                                ? {
                                    backgroundColor: "var(--stamp-flight)",
                                    color: "var(--background)",
                                  }
                                : undefined
                            }
                          >
                            {isBusy ? (
                              <Loader2
                                className="h-3.5 w-3.5 animate-spin"
                                aria-hidden="true"
                              />
                            ) : (
                              <RotateCcw
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                            )}
                            <span>
                              {isConfirming ? "確認還原此快照" : "還原此版本"}
                            </span>
                          </Button>

                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isBusy}
                            aria-label="刪除此快照"
                            onClick={() => void handleDeleteSnapshot(snap.id)}
                            className="h-11 w-11 text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>

                    {/* Snapshot Diff Preview */}
                    <div className="space-y-1.5 rounded-sm border border-dashed border-border bg-card p-2.5 text-xs">
                      {moveCount > 0 ? (
                        <div className="space-y-1">
                          <p className="flex items-center gap-1.5 font-medium text-[color:var(--stamp-food)]">
                            <ShieldCheck
                              className="h-3.5 w-3.5 shrink-0"
                              aria-hidden="true"
                            />
                            <span>
                              以下 {moveCount} 個新項目將移至當日 Plan B
                              保留，不會刪除任何帳目與筆記：
                            </span>
                          </p>
                          <ul className="list-inside list-disc space-y-0.5 pl-1 font-mono text-[11px] text-foreground">
                            {snap.diff.itemsToMoveToPlanB.map((item) => (
                              <li key={item.id}>{item.title}</li>
                            ))}
                          </ul>
                        </div>
                      ) : (
                        <p className="flex items-center gap-1.5 text-muted-foreground">
                          <ShieldCheck
                            className="h-3.5 w-3.5 shrink-0 text-[color:var(--stamp-lodging)]"
                            aria-hidden="true"
                          />
                          <span>
                            還原後將回復 {snap.diff.itemsToRestore.length} 個既有項目排序與時間
                            {recreateCount > 0
                              ? `，並重建 ${recreateCount} 個已刪除項目`
                              : ""}
                            。
                          </span>
                        </p>
                      )}

                      {moveCount > 0 && recreateCount > 0 ? (
                        <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                          <AlertCircle
                            className="h-3 w-3 shrink-0"
                            aria-hidden="true"
                          />
                          <span>
                            另將重建 {recreateCount} 個在快照後曾被刪除的原排程項目。
                          </span>
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
