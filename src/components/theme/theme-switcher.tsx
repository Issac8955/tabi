"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/theme/theme-provider";
import type { ThemePreference } from "@/lib/theme";
import { cn } from "@/lib/utils";

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemePreference;
  label: string;
  ariaLabel: string;
  title: string;
  icon: typeof Monitor;
}> = [
  {
    value: "system",
    label: "系統",
    ariaLabel: "切換為跟隨系統主題",
    title: "跟隨系統",
    icon: Monitor,
  },
  {
    value: "light",
    label: "日間",
    ariaLabel: "切換為日間紙感主題",
    title: "日間紙感",
    icon: Sun,
  },
  {
    value: "dark",
    label: "夜間",
    ariaLabel: "切換為夜間航班主題",
    title: "夜間航班",
    icon: Moon,
  },
];

export function ThemeSwitcher({
  compact = false,
  className,
}: {
  compact?: boolean;
  className?: string;
}) {
  const { preference, setPreference } = useTheme();

  return (
    <div
      role="group"
      aria-label="主題外觀切換"
      data-testid="theme-switcher"
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border border-border bg-secondary/60 p-0.5",
        className,
      )}
    >
      {THEME_OPTIONS.map((option) => {
        const Icon = option.icon;
        const active = preference === option.value;
        return (
          <button
            key={option.value}
            type="button"
            data-theme-option={option.value}
            aria-label={option.ariaLabel}
            aria-pressed={active}
            title={option.title}
            onClick={() => setPreference(option.value)}
            className={cn(
              "inline-flex items-center justify-center gap-1 rounded-sm font-mono font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              compact
                ? "h-6 px-1.5 text-[11px] sm:px-2"
                : "h-7 px-2 text-[11px]",
              active
                ? "border border-border/80 bg-surface text-foreground"
                : "border border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className={compact ? "sr-only sm:not-sr-only" : undefined}>
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
