"use client";

import { useEffect } from "react";
import { ensureActiveOfflineUser } from "@/lib/offline-cache";

export function ActiveUserGuard({ userId }: { userId: string }) {
  useEffect(() => {
    ensureActiveOfflineUser(userId).catch(() => {
      // Ignore storage errors on restricted browsers
    });
  }, [userId]);

  return null;
}
