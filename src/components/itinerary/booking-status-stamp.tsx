import { BOOKING_STATUS_META, type BookingStatusValue } from "@/lib/constants";

export function BookingStatusStamp({
  status,
}: {
  status: BookingStatusValue;
}) {
  const meta = BOOKING_STATUS_META[status];
  return (
    <span
      data-testid={`booking-status-${status}`}
      style={{
        color: meta.cssVar,
        borderColor: meta.cssVar,
        backgroundColor: `color-mix(in srgb, ${meta.cssVar} 12%, transparent)`,
      }}
      className="inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-wide"
    >
      {meta.label}
    </span>
  );
}
