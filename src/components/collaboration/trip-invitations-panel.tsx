"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Ban, Check, Copy, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import {
  createTripInvitationAction,
  revokeTripInvitationAction,
} from "@/actions/collaboration";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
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
import type { InvitableRole } from "@/lib/validations/collaboration";
import type {
  InvitationStatus,
  TripInvitationSummary,
} from "@/services/collaboration";

interface TripInvitationsPanelProps {
  tripId: string;
  isArchived?: boolean;
  invitations: TripInvitationSummary[];
}

const STATUS_META: Record<
  InvitationStatus,
  { label: string; cssVar: string }
> = {
  active: {
    label: "有效",
    cssVar: "var(--stamp-lodging)",
  },
  accepted: {
    label: "已接受",
    cssVar: "var(--stamp-flight)",
  },
  revoked: {
    label: "已撤銷",
    cssVar: "var(--stamp-food)",
  },
  expired: {
    label: "已過期",
    cssVar: "var(--stamp-other)",
  },
};

function formatDateIso(date: Date | string): string {
  const parsed = typeof date === "string" ? new Date(date) : date;
  return parsed.toISOString().slice(0, 10);
}

export function TripInvitationsPanel({
  tripId,
  isArchived = false,
  invitations,
}: TripInvitationsPanelProps) {
  const router = useRouter();
  const [role, setRole] = useState<InvitableRole>("editor");
  const [expiresInDays, setExpiresInDays] = useState<string>("7");
  const [isCreating, setIsCreating] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [latestInviteUrl, setLatestInviteUrl] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsCreating(true);
    setCopied(false);

    try {
      const result = await createTripInvitationAction(tripId, {
        role,
        expiresInDays: Number(expiresInDays),
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      const origin =
        typeof window !== "undefined" ? window.location.origin : "";
      setLatestInviteUrl(`${origin}/invite/${result.data.rawToken}`);
      toast.success("已產生一次性邀請連結");
      router.refresh();
    } catch {
      toast.error("產生邀請連結時發生異常，請稍後再試。");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleCopy() {
    if (!latestInviteUrl) {
      return;
    }

    try {
      await navigator.clipboard.writeText(latestInviteUrl);
      setCopied(true);
      toast.success("已複製邀請連結");
    } catch {
      toast.error("無法自動複製，請手動選取網址複製。");
    }
  }

  async function handleRevoke(invitationId: string) {
    setRevokingId(invitationId);
    try {
      const result = await revokeTripInvitationAction(tripId, invitationId);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("已撤銷邀請連結");
      router.refresh();
    } catch {
      toast.error("撤銷邀請連結時發生異常，請稍後再試。");
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-4 border-t border-dashed border-border pt-4">
      <div className="space-y-1">
        <h3 className="text-sm font-semibold text-foreground">
          產生旅伴邀請連結
        </h3>
        <p className="text-xs text-muted-foreground">
          每條連結僅供一位旅伴一次性使用；資料庫只保存雜湊值，建立後請立即複製分享。
        </p>
      </div>

      <form
        onSubmit={handleCreate}
        className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end"
      >
        <div className="space-y-1.5">
          <Label htmlFor="invite-role">加入權限</Label>
          <Select
            disabled={isCreating || isArchived}
            value={role}
            onValueChange={(value) => setRole(value as InvitableRole)}
          >
            <SelectTrigger id="invite-role">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="editor">編輯者（可編輯行程）</SelectItem>
              <SelectItem value="viewer">檢視者（僅可瀏覽）</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invite-expiry">有效期限</Label>
          <Select
            disabled={isCreating || isArchived}
            value={expiresInDays}
            onValueChange={setExpiresInDays}
          >
            <SelectTrigger id="invite-expiry">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="1">1 天</SelectItem>
              <SelectItem value="7">7 天</SelectItem>
              <SelectItem value="14">14 天</SelectItem>
              <SelectItem value="30">30 天</SelectItem>
            </SelectContent>
          </Select>
        </div>

        <Button type="submit" disabled={isCreating || isArchived}>
          {isCreating ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : (
            <Link2 className="h-4 w-4" aria-hidden="true" />
          )}
          <span>產生邀請連結</span>
        </Button>
      </form>

      {latestInviteUrl ? (
        <div
          style={{
            borderColor:
              "color-mix(in srgb, var(--stamp-lodging) 40%, transparent)",
            backgroundColor:
              "color-mix(in srgb, var(--stamp-lodging) 8%, transparent)",
          }}
          className="space-y-2 rounded-sm border p-3"
        >
          <p className="text-xs font-medium text-foreground">
            新邀請連結（僅顯示這一次，請複製給你的旅伴）：
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              readOnly
              aria-label="邀請連結網址"
              value={latestInviteUrl}
              className="bg-surface font-mono text-xs"
              onFocus={(e) => e.currentTarget.select()}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleCopy}
              className="shrink-0 bg-surface"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>{copied ? "已複製" : "複製連結"}</span>
            </Button>
          </div>
        </div>
      ) : null}

      {invitations.length > 0 ? (
        <div className="space-y-2">
          <p className="font-mono text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            INVITATION LOG
          </p>
          <div className="space-y-2">
            {invitations.map((inv) => {
              const statusMeta = STATUS_META[inv.status];
              return (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      style={{
                        color: statusMeta.cssVar,
                        borderColor: statusMeta.cssVar,
                        backgroundColor: `color-mix(in srgb, ${statusMeta.cssVar} 14%, transparent)`,
                      }}
                      className="inline-flex items-center rounded-sm border px-2 py-0.5 text-xs font-medium"
                    >
                      {statusMeta.label}
                    </span>
                    <TripRoleBadge role={inv.role} />
                    <span className="font-mono text-muted-foreground tabular-nums">
                      到期 {formatDateIso(inv.expiresAt)}
                    </span>
                    {inv.acceptedByName ? (
                      <span className="text-muted-foreground">
                        · {inv.acceptedByName} 已加入
                      </span>
                    ) : null}
                  </div>

                  {inv.status === "active" && !isArchived ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={revokingId === inv.id}
                      onClick={() => handleRevoke(inv.id)}
                      className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                    >
                      {revokingId === inv.id ? (
                        <Loader2
                          className="h-3.5 w-3.5 animate-spin"
                          aria-hidden="true"
                        />
                      ) : (
                        <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>撤銷</span>
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
