import { after } from "next/server";
import {
  dispatchPendingWebPush,
  type PendingPushItem,
} from "@/services/push";

/**
 * Schedules non-blocking Web Push delivery after the Next.js response is sent
 * (ADR-7). Safely no-ops if invoked outside a Next.js request scope (e.g.
 * direct Route Handler / Server Action invocation in Vitest).
 */
export function scheduleWebPushDispatch(items: PendingPushItem[]): void {
  if (!items || items.length === 0) {
    return;
  }

  try {
    after(async () => {
      try {
        await dispatchPendingWebPush(items);
      } catch {
        // Never allow background push errors to surface or crash the worker.
      }
    });
  } catch {
    // Invoked outside a Next.js request scope (e.g. Vitest); skip background scheduling.
  }
}
