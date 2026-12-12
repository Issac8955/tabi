import { z } from "zod";
import { ITINERARY_NOTE_VISIBILITIES } from "@/db/schema";

export const createItineraryNoteSchema = z.object({
  visibility: z
    .enum(ITINERARY_NOTE_VISIBILITIES, {
      message: "筆記可見度須為 shared 或 private",
    })
    .default("shared"),
  content: z
    .string()
    .trim()
    .min(1, "請輸入隨手筆記內容")
    .max(500, "隨手筆記不可超過 500 個字元"),
});

export const updateItineraryNoteSchema = z
  .object({
    visibility: z
      .enum(ITINERARY_NOTE_VISIBILITIES, {
        message: "筆記可見度須為 shared 或 private",
      })
      .optional(),
    content: z
      .string()
      .trim()
      .min(1, "筆記內容不可為空")
      .max(500, "隨手筆記不可超過 500 個字元")
      .optional(),
  })
  .refine(
    (data) => data.visibility !== undefined || data.content !== undefined,
    { message: "請提供至少一項欲更新的欄位" },
  );

export type CreateItineraryNoteInput = z.input<typeof createItineraryNoteSchema>;
export type UpdateItineraryNoteInput = z.input<typeof updateItineraryNoteSchema>;
