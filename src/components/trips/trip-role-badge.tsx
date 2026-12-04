import { Badge } from "@/components/ui/badge";
import type { TripRole } from "@/db/schema";

const ROLE_META: Record<TripRole, { label: string; className: string }> = {
  owner: {
    label: "擁有者",
    className: "border-[#2B4C7E] bg-[#2B4C7E]/10 text-[#2B4C7E]",
  },
  editor: {
    label: "編輯者",
    className: "border-[#2D6A4F] bg-[#2D6A4F]/10 text-[#2D6A4F]",
  },
  viewer: {
    label: "檢視者",
    className: "border-[#5C574F] bg-[#5C574F]/10 text-[#5C574F]",
  },
};

export function TripRoleBadge({ role }: { role: TripRole }) {
  const meta = ROLE_META[role];
  return (
    <Badge variant="stamp" className={meta.className}>
      {meta.label}
    </Badge>
  );
}
