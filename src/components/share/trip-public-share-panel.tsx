"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Clock,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Loader2,
  RefreshCw,
  Save,
  ShieldOff,
} from "lucide-react";
import { toast } from "sonner";
import {
  createOrRotatePublicShareAction,
  revokePublicShareAction,
  updatePublicShareSettingsAction,
} from "@/actions/public-share";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ShareViewMode } from "@/db/schema";
import type { TripPublicShareSummary } from "@/services/public-share";

interface TripPublicSharePanelProps {
  tripId: string;
  isArchived?: boolean;
  activeShare: TripPublicShareSummary | null;
}

function toDatetimeLocalValue(dateValue: Date | string | null | undefined): string {
  if (!dateValue) return "";
  const d = dateValue instanceof Date ? dateValue : new Date(dateValue);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function TripPublicSharePanel({
  tripId,
  isArchived = false,
  activeShare,
}: TripPublicSharePanelProps) {
  const router = useRouter();
  const [isBusy, setIsBusy] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [generatedUrl, setGeneratedUrl] = useState<string | null>(null);

  const [defaultViewMode, setDefaultViewMode] = useState<ShareViewMode>(
    activeShare?.defaultViewMode ?? "standard",
  );
  const [showSharedTickets, setShowSharedTickets] = useState<boolean>(
    activeShare?.showSharedTickets ?? false,
  );
  const [expiresAtLocal, setExpiresAtLocal] = useState<string>(
    toDatetimeLocalValue(activeShare?.expiresAt),
  );
  const [newPassword, setNewPassword] = useState<string>("");

  useEffect(() => {
    setDefaultViewMode(activeShare?.defaultViewMode ?? "standard");
    setShowSharedTickets(activeShare?.showSharedTickets ?? false);
    setExpiresAtLocal(toDatetimeLocalValue(activeShare?.expiresAt));
    setNewPassword("");
  }, [activeShare]);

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

  async function handleSaveSettings() {
    if (!activeShare) return;

    const trimmedPw = newPassword.trim();
    if (trimmedPw.length > 0 && trimmedPw.length < 4) {
      toast.error("通行密碼至少需 4 個字元");
      return;
    }

    let expiresAtIso: string | null = null;
    if (expiresAtLocal.trim().length > 0) {
      const parsed = new Date(expiresAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        toast.error("有效期限格式無效");
        return;
      }
      expiresAtIso = parsed.toISOString();
    }

    setIsSavingSettings(true);
    try {
      const result = await updatePublicShareSettingsAction(tripId, {
        defaultViewMode,
        showSharedTickets,
        expiresAt: expiresAtIso,
        ...(trimmedPw.length > 0 ? { password: trimmedPw } : {}),
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      setNewPassword("");
      toast.success(
        trimmedPw.length > 0
          ? "已儲存分享權限設定並更新密碼（先前已解鎖裝置需重新輸入新密碼）"
          : "已儲存公開分享權限設定",
      );
      router.refresh();
    } catch {
      toast.error("更新公開分享設定時發生異常，請稍後再試。");
    } finally {
      setIsSavingSettings(false);
    }
  }

  async function handleClearPassword() {
    if (!activeShare) return;
    setIsSavingSettings(true);
    try {
      const result = await updatePublicShareSettingsAction(tripId, {
        password: null,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setNewPassword("");
      toast.success("已移除分享通行密碼（舊解鎖工作階段已即時失效）");
      router.refresh();
    } catch {
      toast.error("移除通行密碼時發生異常，請稍後再試。");
    } finally {
      setIsSavingSettings(false);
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
        公開連結採嚴格最小資料揭露：訪客僅可檢視旅程名稱、目的地、天數與已排程行程，並可於登入後自訂出發日期一鍵複製為自己的範本；系統會自動隱藏旅伴名單與電郵、靈感清單、行程備註、記帳分帳及私人憑證。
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
          <p
            data-testid="generated-share-url"
            className="break-all rounded-sm border border-border bg-surface px-2.5 py-2 font-mono text-xs text-foreground"
          >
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

      {activeShare ? (
        <div className="space-y-4 rounded-sm border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs font-semibold tracking-wider text-foreground uppercase">
              公開頁面模式與存取保護設定
            </h3>
            <span className="font-mono text-[11px] text-muted-foreground">
              {activeShare.hasPassword ? "已啟用密碼保護" : "免密碼公開檢視"}
            </span>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="share-default-mode" className="text-xs">
                預設顯示模式
              </Label>
              <Select
                disabled={isSavingSettings || isBusy}
                value={defaultViewMode}
                onValueChange={(value) =>
                  setDefaultViewMode(value as ShareViewMode)
                }
              >
                <SelectTrigger id="share-default-mode" className="bg-surface text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">標準行程本模式（含地圖與備案）</SelectItem>
                  <SelectItem value="companion">同行者大字精簡版（問路卡優先）</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="share-expires-at" className="text-xs">
                有效期限（留空代表永久有效）
              </Label>
              <div className="flex items-center gap-1.5">
                <Input
                  id="share-expires-at"
                  type="datetime-local"
                  disabled={isSavingSettings || isBusy}
                  className="bg-surface text-xs"
                  value={expiresAtLocal}
                  onChange={(e) => setExpiresAtLocal(e.target.value)}
                />
                {expiresAtLocal ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSavingSettings || isBusy}
                    onClick={() => setExpiresAtLocal("")}
                    className="h-9 shrink-0 bg-surface px-2.5 text-xs"
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>清除</span>
                  </Button>
                ) : null}
              </div>
            </div>
          </div>

          <label className="flex cursor-pointer items-start gap-2.5 rounded-sm border border-border bg-surface px-3 py-2.5 text-xs">
            <input
              type="checkbox"
              disabled={isSavingSettings || isBusy}
              checked={showSharedTickets}
              onChange={(e) => setShowSharedTickets(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-foreground"
            />
            <div className="space-y-0.5">
              <span className="font-medium text-foreground">
                同行者模式開放顯示團隊共用票證
              </span>
              <p className="text-[11px] text-muted-foreground">
                同行者大字精簡模式預設完全隱藏票證；勾選此項後僅顯示「團隊共享」票證（私人憑證任何時候皆絕不公開）。
              </p>
            </div>
          </label>

          <div className="space-y-2 rounded-sm border border-border bg-surface p-3">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="share-access-password" className="flex items-center gap-1.5 text-xs">
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {activeShare.hasPassword
                    ? "變更存取通行密碼（選填，留空保持原密碼）"
                    : "設定存取通行密碼（選填，至少 4 碼）"}
                </span>
              </Label>
              {activeShare.hasPassword ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isSavingSettings || isBusy}
                  onClick={handleClearPassword}
                  className="h-7 border-destructive/40 bg-card px-2 text-[11px] text-destructive hover:bg-destructive/5"
                >
                  移除密碼
                </Button>
              ) : null}
            </div>

            <Input
              id="share-access-password"
              type="password"
              autoComplete="new-password"
              placeholder={
                activeShare.hasPassword
                  ? "輸入新密碼（至少 4 個字元）"
                  : "留空代表免密碼即可開啟"
              }
              disabled={isSavingSettings || isBusy}
              className="bg-card text-xs"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
            />
            <p className="text-[11px] text-muted-foreground">
              注意：變更或移除密碼將立即登出所有已解鎖裝置，訪客須使用新密碼重新驗證。
            </p>
          </div>

          <div className="flex justify-end">
            <Button
              type="button"
              size="sm"
              disabled={isArchived || isSavingSettings || isBusy}
              onClick={handleSaveSettings}
            >
              {isSavingSettings ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>儲存分享設定</span>
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={isArchived || isBusy || isSavingSettings}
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
            disabled={isArchived || isBusy || isSavingSettings}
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
