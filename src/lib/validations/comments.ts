import { z } from "zod";

export const createItineraryCommentSchema = z.object({
  content: z
    .string({ message: "請輸入留言內容" })
    .trim()
    .min(1, "請輸入留言內容")
    .max(1000, "留言內容不可超過 1000 個字元"),
  mentionedUserIds: z
    .array(z.string().trim().min(1, "提及使用者識別碼格式無效"))
    .max(50, "單則留言最多提及 50 位成員")
    .default([])
    .transform((ids) => Array.from(new Set(ids))),
});

export type CreateItineraryCommentInput = z.input<
  typeof createItineraryCommentSchema
>;
export type ParsedCreateItineraryCommentInput = z.output<
  typeof createItineraryCommentSchema
>;
