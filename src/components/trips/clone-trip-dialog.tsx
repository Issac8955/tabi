"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { CopyPlus, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cloneTripBlueprintAction } from "@/actions/trips";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { buildDefaultCloneTitle } from "@/lib/validations/share";

interface CloneTripDialogProps {
  sourceTripId: string;
  sourceTitle: string;
  dayCount: number;
  triggerVariant?: "outline" | "default" | "ghost";
  triggerLabel?: string;
  triggerTestId?: string;
}

export function CloneTripDialog({
  sourceTripId,
  sourceTitle,
  dayCount,
  triggerVariant = "outline",
  triggerLabel = "複製藍圖",
  triggerTestId,
}: CloneTripDialogProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [startDate, setStartDate] = useState(() =>
    new Date().toISOString().slice(0, 10),
  );
  const [title, setTitle] = useState(() => buildDefaultCloneTitle(sourceTitle));
  const [includePins, setIncludePins] = useState(true);
  const [includeBudgetStructure, setIncludeBudgetStructure] = useState(false);
  const [includeSharedPacking, setIncludeSharedPacking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!startDate) {
      toast.error("請選擇新旅程的出發日期");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await cloneTripBlueprintAction(sourceTripId, {
        startDate,
        title: title.trim() || undefined,
        includePins,
        includeBudgetStructure,
        includeSharedPacking,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(`已複製藍圖為「${result.data.trip.title}」`);
      setOpen(false);
      router.push(`/trips/${result.data.trip.id}`);
      router.refresh();
    } catch {
      toast.error("複製旅程藍圖時發生異常，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        setOpen(nextOpen);
        if (nextOpen) {
          setTitle(buildDefaultCloneTitle(sourceTitle));
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant={triggerVariant}
          size="sm"
          data-testid={triggerTestId ?? `clone-blueprint-btn-${sourceTripId}`}
          className="bg-surface"
        >
          <CopyPlus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{triggerLabel}</span>
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto">
        <DialogHeader>
          <DialogTitle>從舊旅程藍圖開新團（{dayCount} 天）</DialogTitle>
          <DialogDescription>
            會複製天數架構與已排程行程，並強制剝離所有私人票證、私人筆記、個人帳（is_personal）與原團友名單。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={`blueprint-start-${sourceTripId}`}>
              新出發日期
            </Label>
            <Input
              id={`blueprint-start-${sourceTripId}`}
              type="date"
              required
              disabled={isSubmitting}
              className="font-mono tabular-nums"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`blueprint-title-${sourceTripId}`}>
              新旅程名稱
            </Label>
            <Input
              id={`blueprint-title-${sourceTripId}`}
              type="text"
              maxLength={100}
              disabled={isSubmitting}
              placeholder={buildDefaultCloneTitle(sourceTitle)}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="space-y-2 rounded-sm border border-border bg-card p-3">
            <p className="font-mono text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              BLUEPRINT OPTIONS · 選擇一併帶入結構
            </p>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                data-testid="clone-opt-pins"
                checked={includePins}
                disabled={isSubmitting}
                onChange={(e) => setIncludePins(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-foreground"
              />
              <span>
                <strong className="font-medium text-foreground">
                  帶入常駐地標（trip_pins）
                </strong>
                <span className="block text-[11px] text-muted-foreground">
                  保留酒店、車站與集合點圖釘座標
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                data-testid="clone-opt-budget"
                checked={includeBudgetStructure}
                disabled={isSubmitting}
                onChange={(e) => setIncludeBudgetStructure(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-foreground"
              />
              <span>
                <strong className="font-medium text-foreground">
                  帶入預算上限與外幣匯率結構
                </strong>
                <span className="block text-[11px] text-muted-foreground">
                  複製總預算上限與鎖定外幣匯率（絕不複製歷史記帳與個人帳）
                </span>
              </span>
            </label>

            <label className="flex cursor-pointer items-start gap-2.5 text-xs">
              <input
                type="checkbox"
                data-testid="clone-opt-packing"
                checked={includeSharedPacking}
                disabled={isSubmitting}
                onChange={(e) => setIncludeSharedPacking(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-foreground"
              />
              <span>
                <strong className="font-medium text-foreground">
                  帶入共用打包清單
                </strong>
                <span className="block text-[11px] text-muted-foreground">
                  複製團隊共用裝備並重設勾選（嚴格排除任何私人打包項）
                </span>
              </span>
            </label>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => setOpen(false)}
            >
              取消
            </Button>
            <Button
              type="submit"
              data-testid="clone-blueprint-submit"
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <CopyPlus className="h-4 w-4" aria-hidden="true" />
              )}
              <span>建立新旅程</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
