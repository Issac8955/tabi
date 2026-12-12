"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, UserMinus } from "lucide-react";
import { toast } from "sonner";
import {
  removeTripMemberAction,
  updateTripMemberRoleAction,
} from "@/actions/collaboration";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { InvitableRole } from "@/lib/validations/collaboration";
import type { TripMemberSummary } from "@/services/collaboration";

interface TripMembersPanelProps {
  tripId: string;
  currentUserId: string;
  isOwner: boolean;
  isArchived?: boolean;
  members: TripMemberSummary[];
}

export function TripMembersPanel({
  tripId,
  currentUserId,
  isOwner,
  isArchived = false,
  members,
}: TripMembersPanelProps) {
  const router = useRouter();
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);

  async function handleRoleChange(memberId: string, role: InvitableRole) {
    setBusyMemberId(memberId);
    try {
      const result = await updateTripMemberRoleAction(tripId, memberId, {
        role,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("已更新成員權限");
      router.refresh();
    } catch {
      toast.error("更新成員權限時發生異常，請稍後再試。");
    } finally {
      setBusyMemberId(null);
    }
  }

  async function handleRemove(member: TripMemberSummary) {
    setBusyMemberId(member.id);
    try {
      const result = await removeTripMemberAction(tripId, member.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      if (result.data.selfRemoved) {
        toast.success("你已退出此旅程");
        router.push("/trips");
        router.refresh();
        return;
      }

      toast.success(`已移除「${member.userName}」`);
      router.refresh();
    } catch {
      toast.error("操作未能完成，請稍後再試。");
    } finally {
      setBusyMemberId(null);
    }
  }

  return (
    <div className="space-y-2.5">
      {members.map((member) => {
        const isSelf = member.userId === currentUserId;
        const isMemberOwner = member.role === "owner";
        const isBusy = busyMemberId === member.id;

        return (
          <div
            key={member.id}
            className="flex flex-col gap-3 rounded-sm border border-border bg-card p-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="truncate text-sm font-medium text-foreground">
                  {member.userName}
                </span>
                {isSelf ? (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    （你）
                  </span>
                ) : null}
                <TripRoleBadge role={member.role} />
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground">
                {member.userEmail}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {isOwner && !isMemberOwner && !isArchived ? (
                <>
                  <Select
                    disabled={isBusy}
                    value={member.role}
                    onValueChange={(value) =>
                      handleRoleChange(member.id, value as InvitableRole)
                    }
                  >
                    <SelectTrigger
                      aria-label={`調整 ${member.userName} 權限`}
                      className="h-8 w-28 bg-surface text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="editor">編輯者</SelectItem>
                      <SelectItem value="viewer">檢視者</SelectItem>
                    </SelectContent>
                  </Select>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isBusy}
                    onClick={() => handleRemove(member)}
                    className="h-8 bg-surface px-2.5 text-xs text-destructive hover:text-destructive"
                  >
                    <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>移除</span>
                  </Button>
                </>
              ) : null}

              {isSelf && !isMemberOwner && !isArchived ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => handleRemove(member)}
                  className="h-8 bg-surface px-2.5 text-xs text-destructive hover:text-destructive"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>退出旅程</span>
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
