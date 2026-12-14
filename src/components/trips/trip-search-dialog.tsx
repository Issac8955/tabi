"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Loader2, Lock, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type {
  TripSearchEntityType,
  TripSearchResultItem,
} from "@/services/search";

interface TripSearchDialogProps {
  tripId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onOpenEmergency: () => void;
}

const ENTITY_STAMP_STYLES: Record<TripSearchEntityType, string> = {
  itinerary: "var(--stamp-attraction)",
  ticket: "var(--stamp-flight)",
  packing: "var(--stamp-lodging)",
  shopping: "var(--stamp-shopping)",
  expense: "var(--stamp-food)",
  pin: "var(--stamp-transit)",
  emergency: "var(--stamp-food)",
};

export function TripSearchDialog({
  tripId,
  open,
  onOpenChange,
  onOpenEmergency,
}: TripSearchDialogProps) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<TripSearchResultItem[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    function handleGlobalKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    }
    window.addEventListener("keydown", handleGlobalKeyDown);
    return () => window.removeEventListener("keydown", handleGlobalKeyDown);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setActiveIndex(0);
      setErrorMessage(null);
      return;
    }

    const focusTimer = setTimeout(() => {
      inputRef.current?.focus();
    }, 20);
    return () => clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const trimmed = query.trim();
    if (trimmed.length === 0) {
      setResults([]);
      setActiveIndex(0);
      setIsLoading(false);
      setErrorMessage(null);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setErrorMessage(null);

    const debounceTimer = setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/trips/${encodeURIComponent(tripId)}/search?q=${encodeURIComponent(trimmed)}`,
          {
            method: "GET",
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const body = (await res.json()) as {
          ok?: boolean;
          message?: string;
          data?: { results?: TripSearchResultItem[] };
        };
        if (controller.signal.aborted) {
          return;
        }
        if (!res.ok || !body.ok || !body.data?.results) {
          setErrorMessage(body.message ?? "搜尋未能完成，請稍後再試");
          setResults([]);
          return;
        }
        setResults(body.data.results);
        setActiveIndex(0);
      } catch (err) {
        if (controller.signal.aborted || (err as Error)?.name === "AbortError") {
          return;
        }
        setErrorMessage("搜尋連線失敗，請確認網路狀態");
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      }
    }, 200);

    return () => {
      clearTimeout(debounceTimer);
      controller.abort();
    };
  }, [open, query, tripId]);

  const handleSelectResult = useCallback(
    (item: TripSearchResultItem) => {
      onOpenChange(false);
      if (item.target.tab === "emergency") {
        onOpenEmergency();
        return;
      }
      if (
        item.target.tab === "itinerary" &&
        typeof window !== "undefined" &&
        window.location.pathname === `/trips/${tripId}`
      ) {
        window.dispatchEvent(
          new CustomEvent("tabi:trip-search-jump", {
            detail: { href: item.target.href },
          }),
        );
        return;
      }
      router.push(item.target.href);
    },
    [onOpenChange, onOpenEmergency, router, tripId],
  );

  function handleInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (results.length === 0) {
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
      return;
    }

    if (event.key === "Enter") {
      const target = results[activeIndex];
      if (target) {
        event.preventDefault();
        handleSelectResult(target);
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="trip-search-dialog"
        className="top-3 translate-y-0 gap-0 overflow-hidden p-0 sm:top-[12%] sm:max-w-xl"
      >
        <div className="border-b border-border bg-secondary/50 px-4 py-2.5 pr-10">
          <DialogHeader className="space-y-0.5 text-left">
            <DialogTitle className="flex items-center gap-2 font-mono text-xs tracking-wider uppercase">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>TRIP COMMAND SEARCH · ⌘K</span>
            </DialogTitle>
            <DialogDescription className="text-[11px]">
              快速檢索本旅程的行程項目、票證憑證、打包購物、分帳及緊急資訊（嚴格隔離他人私密項目）
            </DialogDescription>
          </DialogHeader>
        </div>

        <div className="border-b border-border bg-surface px-4 py-3">
          <div className="relative flex items-center">
            <Search
              className="pointer-events-none absolute left-3 h-4 w-4 text-muted-foreground"
              aria-hidden="true"
            />
            <Input
              ref={inputRef}
              type="search"
              data-testid="trip-search-input"
              aria-label="搜尋本旅程內容"
              placeholder="輸入地點、景點、班次、PNR 編號、商品或帳目關鍵字…"
              maxLength={60}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleInputKeyDown}
              className="bg-card pl-9 pr-9 text-sm"
            />
            {isLoading ? (
              <Loader2
                className="absolute right-3 h-4 w-4 animate-spin text-muted-foreground"
                aria-hidden="true"
              />
            ) : null}
          </div>
        </div>

        <div className="max-h-[52vh] space-y-1.5 overflow-y-auto bg-card p-3">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          {!isLoading && query.trim().length === 0 ? (
            <div className="px-3 py-6 text-center text-xs text-muted-foreground">
              輸入關鍵字開始搜尋，可使用方向鍵 ↑↓ 選擇並按 Enter 直達。
            </div>
          ) : null}

          {!isLoading &&
          query.trim().length > 0 &&
          results.length === 0 &&
          !errorMessage ? (
            <div
              data-testid="trip-search-empty"
              className="rounded-sm border border-dashed border-border bg-surface px-3 py-6 text-center text-xs text-muted-foreground"
            >
              找不到符合「{query.trim()}」的旅程內容。
            </div>
          ) : null}

          {results.map((item, idx) => {
            const isSelected = idx === activeIndex;
            const cssVar = ENTITY_STAMP_STYLES[item.entityType];

            return (
              <button
                key={item.id}
                type="button"
                data-testid="trip-search-result-item"
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => handleSelectResult(item)}
                className={cn(
                  "flex w-full items-center justify-between gap-3 rounded-sm border px-3 py-2.5 text-left transition-colors",
                  isSelected
                    ? "border-foreground bg-surface"
                    : "border-border bg-surface/70 hover:border-foreground/50 hover:bg-surface",
                )}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      style={{
                        color: cssVar,
                        borderColor: `color-mix(in srgb, ${cssVar} 40%, transparent)`,
                        backgroundColor: `color-mix(in srgb, ${cssVar} 12%, transparent)`,
                      }}
                      className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                    >
                      {item.categoryLabel}
                    </span>
                    {item.isPrivate ? (
                      <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>僅本人</span>
                      </span>
                    ) : null}
                    <span className="truncate text-sm font-semibold text-foreground">
                      {item.title}
                    </span>
                  </div>
                  {item.subtitle ? (
                    <p className="truncate text-xs text-muted-foreground">
                      {item.subtitle}
                    </p>
                  ) : null}
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}
