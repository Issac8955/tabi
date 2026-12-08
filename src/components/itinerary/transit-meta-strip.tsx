import { Clock, TrainFront } from "lucide-react";
import type { TransitMeta } from "@/db/schema";
import { TRANSIT_MODE_META } from "@/lib/constants";

interface TransitMetaStripProps {
  transitMeta: TransitMeta | null | undefined;
}

function formatDuration(minutes: number): string {
  if (minutes < 60) {
    return `${minutes} 分鐘`;
  }
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours} 小時 ${mins} 分` : `${hours} 小時`;
}

export function TransitMetaStrip({ transitMeta }: TransitMetaStripProps) {
  if (!transitMeta) {
    return null;
  }

  const modeLabel = TRANSIT_MODE_META[transitMeta.mode]?.label ?? "交通";

  return (
    <div
      data-testid="transit-meta-strip"
      className="rounded-sm border border-dashed border-border bg-card px-2.5 py-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span
          style={{
            color: "var(--stamp-transit)",
            borderColor:
              "color-mix(in srgb, var(--stamp-transit) 40%, transparent)",
            backgroundColor:
              "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
          }}
          className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
        >
          <TrainFront className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>{modeLabel}</span>
        </span>

        {transitMeta.lineName ? (
          <span className="font-mono text-xs font-semibold text-foreground">
            {transitMeta.lineName}
          </span>
        ) : null}

        {transitMeta.platformOrGate ? (
          <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
            月台／閘口 {transitMeta.platformOrGate}
          </span>
        ) : null}

        {transitMeta.durationMinutes !== null ? (
          <span className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
            <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{formatDuration(transitMeta.durationMinutes)}</span>
          </span>
        ) : null}

        {transitMeta.fareAmount !== null ? (
          <span className="font-mono text-[11px] font-medium text-foreground tabular-nums">
            車費 {transitMeta.fareAmount}
            {transitMeta.fareCurrency ? ` ${transitMeta.fareCurrency}` : ""}
          </span>
        ) : null}
      </div>

      {transitMeta.contactNote ? (
        <p className="mt-1 break-words text-[11px] text-muted-foreground">
          接駁備註：{transitMeta.contactNote}
        </p>
      ) : null}
    </div>
  );
}
