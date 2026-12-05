import { z } from "zod";
import { isValidIsoDate } from "@/lib/date";

const CLONE_SUFFIX = "（複製）";
const MAX_TRIP_TITLE_LENGTH = 100;

export const cloneSharedTripSchema = z.object({
  startDate: z
    .string()
    .trim()
    .refine(isValidIsoDate, "出發日期格式無效（須為 YYYY-MM-DD）"),
  title: z
    .string()
    .trim()
    .max(
      MAX_TRIP_TITLE_LENGTH,
      `旅程名稱不可超過 ${MAX_TRIP_TITLE_LENGTH} 個字元`,
    )
    .optional()
    .transform((value) => (value && value.length > 0 ? value : undefined)),
});

export function buildDefaultCloneTitle(sourceTitle: string): string {
  const trimmed = sourceTitle.trim() || "未命名旅程";
  const maxBaseLength = MAX_TRIP_TITLE_LENGTH - CLONE_SUFFIX.length;
  const base =
    trimmed.length > maxBaseLength
      ? trimmed.slice(0, maxBaseLength)
      : trimmed;
  return `${base}${CLONE_SUFFIX}`;
}

export type CloneSharedTripInput = z.input<typeof cloneSharedTripSchema>;
export type ParsedCloneSharedTripInput = z.output<typeof cloneSharedTripSchema>;
