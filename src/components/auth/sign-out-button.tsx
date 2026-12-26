"use client";

import { useState } from "react";
import { Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { authClient } from "@/lib/auth-client";
import { clearClientOfflineState } from "@/lib/offline-cache";
import { cleanupPushSubscriptionOnSignOut } from "@/lib/push-client";
import { performSignOut } from "@/lib/sign-out";

export function SignOutButton() {
  const [isPending, setIsPending] = useState(false);

  async function handleSignOut() {
    setIsPending(true);
    try {
      await performSignOut({
        beforeSignOut: () => cleanupPushSubscriptionOnSignOut(),
        signOut: () => authClient.signOut(),
        clearOfflineState: () => clearClientOfflineState(),
        navigate: (url) => {
          window.location.assign(url);
        },
      });
    } catch {
      toast.error("登出時發生異常，請稍後再試。");
      setIsPending(false);
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={isPending}
      onClick={handleSignOut}
      className="bg-surface"
    >
      {isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
      ) : (
        <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      <span>登出</span>
    </Button>
  );
}
