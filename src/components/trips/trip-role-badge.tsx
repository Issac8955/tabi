import { Badge } from "@/components/ui/badge";
import type { TripRole } from "@/db/schema";

const ROLE_META: Record<TripRole, { label: string; cssVar: string }> = {
  owner: {
    label: "擁有者",
    cssVar: "var(--stamp-flight)",
  },
  editor: {
    label: "編輯者",
    cssVar: "var(--stamp-lodging)",
  },
  viewer: {
    label: "檢視者",
    cssVar: "var(--stamp-other)",
  },
};

export function TripRoleBadge({ role }: { role: TripRole }) {
  const meta = ROLE_META[role];
  return (
    <Badge
      variant="stamp"
      style={{
        color: meta.cssVar,
        borderColor: meta.cssVar,
        backgroundColor: `color-mix(in srgb, ${meta.cssVar} 14%, transparent)`,
      }}
    >
      {meta.label}
    </Badge>
  );
}
