"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { shouldStartNavigationProgress } from "@/lib/navigation-progress";
import { cn } from "@/lib/utils";

const SAFETY_FINISH_MS = 8000;
const TRICKLE_INTERVAL_MS = 260;

export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const routeKey = `${pathname ?? ""}?${searchParams?.toString() ?? ""}`;

  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);

  const activeRef = useRef(false);
  const prevRouteKeyRef = useRef(routeKey);
  const trickleTimerRef = useRef<number | null>(null);
  const safetyTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const resetTimerRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (trickleTimerRef.current !== null) {
      window.clearInterval(trickleTimerRef.current);
      trickleTimerRef.current = null;
    }
    if (safetyTimerRef.current !== null) {
      window.clearTimeout(safetyTimerRef.current);
      safetyTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (resetTimerRef.current !== null) {
      window.clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }
  }, []);

  const finish = useCallback(() => {
    clearTimers();
    if (!activeRef.current) {
      return;
    }
    activeRef.current = false;
    setProgress(100);
    hideTimerRef.current = window.setTimeout(() => {
      setVisible(false);
      resetTimerRef.current = window.setTimeout(() => {
        setProgress(0);
      }, 220);
    }, 180);
  }, [clearTimers]);

  const start = useCallback(() => {
    clearTimers();
    activeRef.current = true;
    setVisible(true);
    setProgress(18);

    trickleTimerRef.current = window.setInterval(() => {
      setProgress((prev) => {
        if (prev >= 85) {
          return prev;
        }
        return prev + (88 - prev) * 0.16;
      });
    }, TRICKLE_INTERVAL_MS);

    safetyTimerRef.current = window.setTimeout(() => {
      finish();
    }, SAFETY_FINISH_MS);
  }, [clearTimers, finish]);

  useEffect(() => {
    if (prevRouteKeyRef.current !== routeKey) {
      prevRouteKeyRef.current = routeKey;
      finish();
    }
  }, [routeKey, finish]);

  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element)) {
        return;
      }

      const anchor = target.closest("a[href]");
      if (!anchor) {
        return;
      }

      const href = anchor.getAttribute("href") ?? "";
      const shouldStart = shouldStartNavigationProgress({
        href,
        currentHref: window.location.href,
        target: anchor.getAttribute("target"),
        hasDownload: anchor.hasAttribute("download"),
        button: event.button,
        metaKey: event.metaKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        altKey: event.altKey,
        defaultPrevented: event.defaultPrevented,
      });

      if (shouldStart) {
        start();
      }
    }

    document.addEventListener("click", handleDocumentClick);
    return () => {
      document.removeEventListener("click", handleDocumentClick);
      clearTimers();
    };
  }, [start, clearTimers]);

  return (
    <div
      aria-hidden="true"
      className={cn(
        "pointer-events-none fixed inset-x-0 top-0 z-[60] h-[2px] transition-opacity duration-200 motion-reduce:transition-none print:hidden",
        visible ? "opacity-100" : "opacity-0",
      )}
    >
      <div
        className="h-full bg-foreground transition-[width] duration-200 ease-out motion-reduce:transition-none"
        style={{ width: `${progress}%` }}
      />
    </div>
  );
}
