"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Loader2, Lock } from "lucide-react";
import { toast } from "sonner";
import { setTripArchivedAction } from "@/actions/trips";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface TripArchiveCardProps {
  tripId: string;
  tripTitle: string;
  archivedAt: Date | string | null;
}

export function TripArchiveCard({
  tripId,
  tripTitle,
  archivedAt,
}: TripArchiveCardProps) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const isArchived = Boolean(archivedAt);
  const targetArchived = !isArchived;

  async function handleConfirm() {
    setIsSubmitting(true);
    try {
      const result = await setTripArchivedAction(tripId, targetArchived);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(
        targetArchived
          ? `已將「${tripTitle}」歸檔鎖定為唯讀回憶冊`
          : `已解除「${tripTitle}」的歸檔鎖定`,
      );
      setConfirmOpen(false);
      router.refresh();
    } catch {
      toast.error("切換歸檔狀態時發生異常，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <>
      <Card
        data-testid="trip-archive-card"
        className="overflow-hidden border-border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Archive className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              ARCHIVE FREEZE · 歸檔回憶冊鎖定
            </span>
          </div>
          {isArchived ? (
            <span
              style={{
                color: "var(--stamp-transit)",
                borderColor:
                  "color-mix(in srgb, var(--stamp-transit) 55%, transparent)",
                backgroundColor:
                  "color-mix(in srgb, var(--stamp-transit) 10%, transparent)",
              }}
              className="rounded-sm border-2 border-double px-2 py-0.5 font-mono text-[10px] font-semibold"
            >
              ARCHIVED
            </span>
          ) : (
            <span className="font-mono text-xs text-muted-foreground">
              僅擁有者可鎖定
            </span>
          )}
        </div>

        <div className="space-y-4 bg-surface p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              {isArchived
                ? "此旅程目前已歸檔鎖定為唯讀回憶冊"
                : "歸檔鎖定旅程（唯讀保護）"}
            </h2>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {isArchived
                ? "所有團友（包含擁有者）目前皆無法修改行程、記帳、票證或準備清單；既有的公開分享連結仍維持唯讀紀念頁可瀏覽。如需補記內容，可隨時解除歸檔。"
                : "旅程結束並結算完成後，可將整份行程設為唯讀回憶冊，防止日後誤改歷史行程或帳目；既有的公開分享連結仍可持續瀏覽。"}
            </p>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              variant={isArchived ? "outline" : "default"}
              data-testid="trip-archive-toggle-btn"
              onClick={() => setConfirmOpen(true)}
              className="min-h-[44px]"
            >
              {isArchived ? (
                <>
                  <ArchiveRestore className="h-4 w-4" aria-hidden="true" />
                  <span>解除歸檔鎖定</span>
                </>
              ) : (
                <>
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>歸檔鎖定旅程</span>
                </>
              )}
            </Button>
          </div>
        </div>
      </Card>

      <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>
              {targetArchived ? "確認歸檔鎖定旅程？" : "確認解除歸檔鎖定？"}
            </DialogTitle>
            <DialogDescription>
              {targetArchived
                ? `將「${tripTitle}」設為已歸檔回憶冊後，所有成員（含擁有者）的編輯、新增支出、票證與清單寫入操作都會被鎖定；既有的公開分享頁 /share 仍維持唯讀可瀏覽。`
                : `解除「${tripTitle}」的歸檔鎖定後，擁有者與編輯者將恢復行程、帳務與準備清單的編輯權限。`}
            </DialogDescription>
          </DialogHeader>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setConfirmOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              data-testid="trip-archive-confirm-btn"
              disabled={isSubmitting}
              onClick={handleConfirm}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{targetArchived ? "確認歸檔鎖定" : "確認解除歸檔"}</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
