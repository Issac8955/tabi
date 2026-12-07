import { CATEGORY_META } from "@/lib/constants";

/**
 * Subtle decorative backdrop layer for the unauthenticated boarding-pass entry.
 * Purely visual (`aria-hidden="true"`), non-interactive, and suppressed on mobile/reduced-motion.
 */
export function LandingAtmosphereLayer() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-0 overflow-hidden"
    >
      {/* Desktop dashed flight arc + slow traveling ink pulse */}
      <svg
        viewBox="0 0 1440 900"
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        className="hidden h-full w-full text-foreground lg:block"
      >
        <path
          d="M-60 660 C 260 440, 620 220, 1140 240 C 1290 246, 1390 210, 1500 150"
          stroke="currentColor"
          strokeOpacity="0.09"
          strokeWidth="1.25"
          strokeDasharray="4 6"
        />
        <path
          d="M-60 660 C 260 440, 620 220, 1140 240 C 1290 246, 1390 210, 1500 150"
          className="tabi-flight-travel"
          stroke="var(--stamp-flight)"
          strokeOpacity="0.4"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray="18 462"
        />
        <path
          d="M120 860 C 480 720, 920 650, 1480 460"
          stroke="currentColor"
          strokeOpacity="0.07"
          strokeWidth="1"
          strokeDasharray="3 7"
        />
        <circle cx="1140" cy="240" r="3" fill="var(--stamp-flight)" fillOpacity="0.3" />
        <circle cx="340" cy="430" r="2.5" fill="currentColor" fillOpacity="0.16" />
      </svg>

      {/* Low-opacity passport circular stamp watermarks */}
      <svg
        viewBox="0 0 160 160"
        className="absolute top-12 left-8 hidden h-36 w-36 text-foreground opacity-[0.06] md:block"
        fill="none"
      >
        <circle
          cx="80"
          cy="80"
          r="68"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeDasharray="4 3"
        />
        <circle cx="80" cy="80" r="52" stroke="currentColor" strokeWidth="1" />
        <text
          x="80"
          y="72"
          textAnchor="middle"
          fill="currentColor"
          fontSize="11"
          fontFamily="monospace"
          letterSpacing="2"
        >
          HKG · TABI
        </text>
        <text
          x="80"
          y="92"
          textAnchor="middle"
          fill="currentColor"
          fontSize="9"
          fontFamily="monospace"
          letterSpacing="1.5"
        >
          DEPARTURE
        </text>
      </svg>

      <svg
        viewBox="0 0 160 160"
        className="absolute right-10 bottom-10 hidden h-40 w-40 -rotate-12 text-foreground opacity-[0.06] md:block"
        fill="none"
      >
        <circle cx="80" cy="80" r="68" stroke="currentColor" strokeWidth="1.5" />
        <circle
          cx="80"
          cy="80"
          r="54"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="2 4"
        />
        <text
          x="80"
          y="72"
          textAnchor="middle"
          fill="currentColor"
          fontSize="11"
          fontFamily="monospace"
          letterSpacing="2"
        >
          NRT · ENTRY
        </text>
        <text
          x="80"
          y="92"
          textAnchor="middle"
          fill="currentColor"
          fontSize="9"
          fontFamily="monospace"
          letterSpacing="1.5"
        >
          ARRIVAL
        </text>
      </svg>
    </div>
  );
}

/**
 * Static tactile notebook preview stack shown alongside the entry boarding pass.
 * Uses pure `<div>` elements (no `<button>` or `<a>`) to keep entry interactions unambiguous.
 */
export function LandingNotebookPreview() {
  const attractionMeta = CATEGORY_META.attraction;
  const lodgingMeta = CATEGORY_META.lodging;

  return (
    <div
      aria-label="旅本功能預覽卡片"
      className="space-y-3"
    >
      {/* 1. Stub Itinerary Timeline Note Card */}
      <div className="rounded-md border border-border bg-surface lg:-rotate-[1deg] lg:transition-transform lg:duration-200 lg:ease-out lg:hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:transform-none">
        <div className="flex items-stretch">
          <div className="flex w-[76px] shrink-0 flex-col justify-between bg-secondary/40 px-2.5 py-3 font-mono tabular-nums">
            <span className="text-[10px] font-medium tracking-wider text-muted-foreground">
              DAY 01
            </span>
            <span className="text-xs font-semibold text-foreground">09:30</span>
          </div>
          <div className="min-w-0 flex-1 border-l border-dashed border-border px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span
                  style={{
                    color: attractionMeta.cssVar,
                    borderColor: attractionMeta.cssVar,
                    backgroundColor: `color-mix(in srgb, ${attractionMeta.cssVar} 14%, transparent)`,
                  }}
                  className="inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-medium"
                >
                  {attractionMeta.label}
                </span>
                <span className="truncate text-sm font-semibold text-foreground">
                  淺草寺雷門
                </span>
              </div>
              <span className="shrink-0 rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                出示當地地址
              </span>
            </div>
            <p className="mt-1 truncate font-mono text-[11px] text-muted-foreground">
              東京都台東区浅草2-3-1
            </p>
          </div>
        </div>
      </div>

      {/* 2 & 3. Split Expense + Boarding Ticket Stub Row */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Companion Expense Split Card */}
        <div className="rounded-md border border-border bg-card p-3.5 lg:rotate-[0.8deg] lg:transition-transform lg:duration-200 lg:ease-out lg:hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:transform-none">
          <div className="flex items-center justify-between gap-2 border-b border-dashed border-border pb-2">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              EXPENSE · SPLIT
            </span>
            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
              FX 0.05
            </span>
          </div>
          <div className="mt-2.5 space-y-1.5">
            <p className="text-sm font-semibold text-foreground">拉麵晚餐分帳</p>
            <p className="font-mono text-xs font-medium text-foreground tabular-nums">
              JPY 6,000 ≈ HKD 300
            </p>
            <div className="inline-flex items-center rounded-sm border border-border bg-surface px-2 py-0.5 text-[11px] text-muted-foreground">
              最少轉帳結算：1 筆完成
            </div>
          </div>
        </div>

        {/* Ticket Stub + Decorative Vector QR Card */}
        <div className="rounded-md border border-border bg-surface p-3.5 lg:-rotate-[0.6deg] lg:transition-transform lg:duration-200 lg:ease-out lg:hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:transform-none">
          <div className="flex items-center justify-between gap-2 border-b border-dashed border-border pb-2">
            <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
              BOARDING STUB · CX504
            </span>
            <span
              style={{
                color: lodgingMeta.cssVar,
                borderColor: lodgingMeta.cssVar,
                backgroundColor: `color-mix(in srgb, ${lodgingMeta.cssVar} 14%, transparent)`,
              }}
              className="inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-[10px] font-medium"
            >
              離線可用
            </span>
          </div>
          <div className="mt-2.5 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <p className="truncate text-sm font-semibold text-foreground">
                登機證與票證庫
              </p>
              <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                PNR · CX504OK
              </p>
            </div>
            {/* Decorative miniature vector QR */}
            <svg
              aria-hidden="true"
              viewBox="0 0 28 28"
              className="h-10 w-10 shrink-0 rounded-sm border border-border bg-card p-1 text-foreground"
              fill="currentColor"
            >
              <rect x="2" y="2" width="8" height="8" rx="0.5" />
              <rect x="4" y="4" width="4" height="4" fill="var(--card)" />
              <rect x="5" y="5" width="2" height="2" />
              <rect x="18" y="2" width="8" height="8" rx="0.5" />
              <rect x="20" y="4" width="4" height="4" fill="var(--card)" />
              <rect x="21" y="5" width="2" height="2" />
              <rect x="2" y="18" width="8" height="8" rx="0.5" />
              <rect x="4" y="20" width="4" height="4" fill="var(--card)" />
              <rect x="5" y="21" width="2" height="2" />
              <rect x="12" y="3" width="2" height="2" />
              <rect x="14" y="6" width="2" height="2" />
              <rect x="12" y="11" width="3" height="3" />
              <rect x="17" y="12" width="2" height="2" />
              <rect x="21" y="13" width="4" height="2" />
              <rect x="4" y="13" width="4" height="2" />
              <rect x="13" y="17" width="2" height="4" />
              <rect x="17" y="18" width="3" height="2" />
              <rect x="22" y="18" width="4" height="4" />
              <rect x="16" y="23" width="4" height="3" />
            </svg>
          </div>
        </div>
      </div>
    </div>
  );
}
