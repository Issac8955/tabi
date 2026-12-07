"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  ExternalLink,
  Globe,
  Loader2,
  RefreshCw,
  ShieldOff,
} from "lucide-react";
import { toast } from "sonner";
import {
  createOrRotatePublicShareAction,
  revokePublicShareAction,
} from "@/actions/public-share";
import { Button } from "@/components/ui/button";
import type { TripPublicShareSummary } from "@/services/public-share";

interface TripPublicSharePanelProps {
  tripId: string;
  activeShare: TripPublicShareSummary | null;
}

export function TripPublicSharePanel({
  tripId,
  activeShare,
}: TripPublicSharePanelProps) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);

  async function handleEnableOrRotate() {
    setIsBusy(true);
    try {
      const result = await createOrRotatePublicShareAction(tripId);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      const fullUrl =
        typeof window !== "undefined"
          ? `${window.location.origin}${result.data.sharePath}`
          : result.data.sharePath;
      setGeneratedUrl(fullUrl);
      toast.success(
        activeShare
          ? "已重置唯讀公開連結（舊連結已立即失效）"
          : "已啟用唯讀公開分享連結",
      );
      router.refresh();
    } catch {
      toast.error("產生公開分享連結時發生異常，請稍後再試。");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleRevoke() {
    setIsBusy(true);
    try {
      const result = await revokePublicShareAction(tripId);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setGeneratedUrl(null);
      toast.success("已停用唯讀公開分享連結");
      router.refresh();
    } catch {
      toast.error("停用公開分享連結時發生異常，請稍後再試。");
    } finally {
      setIsBusy(false);
    }
  }

  async function handleCopyUrl() {
    if (!generatedUrl) {
      return;
    }
    try {
      await navigator.clipboard.writeText(generatedUrl);
      toast.success("已複製公開分享連結");
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <div className="space-y-4">
      <div className="rounded-sm border border-border bg-card p-3.5 text-xs leading-relaxed text-muted-foreground">
        公開連結採嚴格最小資料揭露：訪客僅可檢視旅程名稱、目的地、天數與已排程行程，並可於登入後自訂出發日期一鍵複製為自己的範本；系統會自動隱藏旅伴名單與電郵、靈感清單、行程備註、記帳分帳及票證庫。
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-border bg-card px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs">
          <Globe className="h-4 w-4 text-foreground" aria-hidden="true" />
          <span className="font-semibold text-foreground">
            {activeShare ? "目前狀態：已啟用唯讀公開連結" : "目前狀態：未公開（僅限旅程成員）"}
          </span>
        </div>

        {activeShare ? (
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            已被複製 {activeShare.cloneCount} 次
          </span>
        ) : null}
      </div>

      {generatedUrl ? (
        <div
          style={{
            borderColor: "color-mix(in srgb, var(--stamp-lodging) 40%, transparent)",
            backgroundColor: "color-mix(in srgb, var(--stamp-lodging) 8%, transparent)",
          }}
          className="space-y-2 rounded-sm border p-3.5"
        >
          <p className="text-xs font-semibold text-[color:var(--stamp-lodging)]">
            請立即複製保存以下公開分享連結（基於安全原則，系統僅儲存雜湊，不會再次顯示明文網址）：
          </p>
          <p className="break-all rounded-sm border border-border bg-surface px-2.5 py-2 font-mono text-xs text-foreground">
            {generatedUrl}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleCopyUrl}
              className="h-8 bg-surface text-xs"
            >
              <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              <span>複製連結</span>
            </Button>

            <Button
              asChild
              size="sm"
              variant="outline"
              className="h-8 bg-surface text-xs"
            >
              <a
                href={generatedUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>開啟預覽</span>
              </a>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isBusy}
          onClick={handleEnableOrRotate}
        >
          {isBusy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>{activeShare ? "重置新公開連結" : "啟用唯讀公開分享"}</span>
        </Button>

        {activeShare ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={isBusy}
            onClick={handleRevoke}
            className="border-destructive/40 bg-surface text-destructive hover:bg-destructive/5 hover:text-destructive"
          >
            <ShieldOff className="h-3.5 w-3.5" aria-hidden="true" />
            <span>停用公開分享</span>
          </Button>
        ) : null}
      </div>
    </div>
  );
}
