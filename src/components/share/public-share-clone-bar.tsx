"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { CopyPlus, Download, Loader2, LogIn } from "lucide-react";
import { toast } from "sonner";
import { clonePublicSharedTripAction } from "@/actions/public-share";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

interface PublicShareCloneBarProps {
  rawToken: string;
  defaultCloneTitle: string;
  dayCount: number;
  isSignedIn: boolean;
}

export function PublicShareCloneBar({
  rawToken,
  defaultCloneTitle,
  dayCount,
  isSignedIn,
}: PublicShareCloneBarProps) {
  const [startDate, setStartDate] = useState("");
  const [title, setTitle] = useState(defaultCloneTitle);
  const [includePins, setIncludePins] = useState(true);
  const [includeBudgetStructure, setIncludeBudgetStructure] = useState(false);
  const [includeSharedPacking, setIncludeSharedPacking] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const icsHref = startDate
    ? `/api/share/${rawToken}/ics?startDate=${encodeURIComponent(startDate)}`
    : `/api/share/${rawToken}/ics`;

  if (!isSignedIn) {
    const safeNext = resolveSafeNextPath(`/share/${rawToken}`);
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-surface p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-foreground">
            喜歡這份行程安排？
          </p>
          <p className="text-xs text-muted-foreground">
            登入 Tabi 後即可選擇你的出發日期，將這 {dayCount} 天已排程行程一鍵複製為自己的旅程，或先匯出至行事曆。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="bg-card">
            <a href={icsHref}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>下載 .ics 行事曆</span>
            </a>
          </Button>

          <Button asChild size="sm">
            <Link href={`/?next=${encodeURIComponent(safeNext)}`}>
              <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
              <span>登入並複製此行程範本</span>
            </Link>
          </Button>
        </div>
      </div>
    );
  }

  async function handleClone(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!startDate) {
      toast.error("請先選擇你的新出發日期");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await clonePublicSharedTripAction(rawToken, {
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

      toast.success(`已成功複製為「${result.data.trip.title}」`);
      // Full navigation resets Document Referrer Policy cleanly when leaving /share/[token].
      window.location.assign(`/trips/${result.data.trip.id}`);
    } catch {
      toast.error("複製行程範本時發生異常，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form
      onSubmit={handleClone}
      className="space-y-3 rounded-md border border-border bg-surface p-4"
    >
      <div className="space-y-0.5">
        <p className="text-sm font-semibold text-foreground">
          一鍵複製為你的新旅程（共 {dayCount} 天）
        </p>
        <p className="text-xs text-muted-foreground">
          系統會依你選擇的新出發日期重新建立天數與已排程行程，成為由你擁有的獨立旅程。
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1">
          <Label htmlFor="clone-start-date" className="text-xs">
            新出發日期
          </Label>
          <Input
            id="clone-start-date"
            type="date"
            required
            disabled={isSubmitting}
            className="font-mono text-xs tabular-nums"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
          />
        </div>

        <div className="space-y-1">
          <Label htmlFor="clone-title" className="text-xs">
            新旅程名稱（可自訂）
          </Label>
          <Input
            id="clone-title"
            type="text"
            maxLength={100}
            placeholder={defaultCloneTitle}
            disabled={isSubmitting}
            className="text-xs"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm" className="h-9 bg-card">
            <a href={icsHref}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>下載 .ics</span>
            </a>
          </Button>

          <Button type="submit" size="sm" disabled={isSubmitting} className="h-9">
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <CopyPlus className="h-4 w-4" aria-hidden="true" />
            )}
            <span>一鍵複製到我的旅程</span>
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-dashed border-border pt-2.5 text-xs">
        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            data-testid="share-clone-opt-pins"
            checked={includePins}
            disabled={isSubmitting}
            onChange={(e) => setIncludePins(e.target.checked)}
            className="h-3.5 w-3.5 accent-foreground"
          />
          <span>帶入常駐地標</span>
        </label>

        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            data-testid="share-clone-opt-budget"
            checked={includeBudgetStructure}
            disabled={isSubmitting}
            onChange={(e) => setIncludeBudgetStructure(e.target.checked)}
            className="h-3.5 w-3.5 accent-foreground"
          />
          <span>帶入預算分類結構</span>
        </label>

        <label className="inline-flex cursor-pointer items-center gap-1.5">
          <input
            type="checkbox"
            data-testid="share-clone-opt-packing"
            checked={includeSharedPacking}
            disabled={isSubmitting}
            onChange={(e) => setIncludeSharedPacking(e.target.checked)}
            className="h-3.5 w-3.5 accent-foreground"
          />
          <span>帶入共用打包清單</span>
        </label>
      </div>
    </form>
  );
}
