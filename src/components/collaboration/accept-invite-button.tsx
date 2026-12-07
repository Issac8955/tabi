"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { acceptTripInvitationAction } from "@/actions/collaboration";
import { Button } from "@/components/ui/button";

export function AcceptInviteButton({ token }: { token: string }) {
  const [isPending, setIsPending] = useState(false);

  async function handleAccept() {
    setIsPending(true);
    try {
      const result = await acceptTripInvitationAction(token);
      if (!result.ok) {
        toast.error(result.message);
        setIsPending(false);
        return;
      }

      toast.success("已成功加入旅程！");
      // Full navigation ensures Document Referrer Policy resets cleanly after leaving /invite/[token].
      window.location.assign(`/trips/${result.data.tripId}`);
    } catch {
      toast.error("接受邀請時發生異常，請稍後再試。");
      setIsPending(false);
    }
  }

  return (
    <Button
      type="button"
      onClick={handleAccept}
      disabled={isPending}
      className="w-full sm:w-auto"
    >
      {isPending ? (
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      ) : (
        <Check className="h-4 w-4" aria-hidden="true" />
      )}
      <span>確認加入此旅程</span>
    </Button>
  );
}
