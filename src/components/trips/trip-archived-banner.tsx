import Link from "next/link";
import { Archive, Lock } from "lucide-react";

interface TripArchivedBannerProps {
  tripId: string;
  isOwner: boolean;
}

export function TripArchivedBanner({
  tripId,
  isOwner,
}: TripArchivedBannerProps) {
  return (
    <div
      data-testid="trip-archived-banner"
      className="border-b border-border bg-card print:hidden"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            style={{
              color: "var(--stamp-transit)",
              borderColor:
                "color-mix(in srgb, var(--stamp-transit) 55%, transparent)",
              backgroundColor:
                "color-mix(in srgb, var(--stamp-transit) 10%, transparent)",
            }}
            className="inline-flex items-center gap-1.5 rounded-sm border-2 border-double px-2 py-0.5 font-mono text-[11px] font-semibold tracking-wider uppercase"
          >
            <Archive className="h-3 w-3" aria-hidden="true" />
            <span>ARCHIVED · 唯讀回憶冊</span>
          </span>

          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              此旅程已鎖定保存，所有編輯、新增支出與排序操作已停用；仍可瀏覽與匯出備份。
            </span>
          </span>
        </div>

        {isOwner ? (
          <Link
            href={`/trips/${tripId}/settings`}
            className="font-mono text-xs font-medium text-foreground underline underline-offset-4 hover:opacity-80"
          >
            前往設定解除歸檔
          </Link>
        ) : null}
      </div>
    </div>
  );
}
