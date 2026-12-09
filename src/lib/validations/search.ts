import { z } from "zod";

export const tripSearchQuerySchema = z.object({
  q: z
    .string({ message: "請輸入搜尋關鍵字" })
    .trim()
    .min(1, "請輸入搜尋關鍵字")
    .max(60, "搜尋關鍵字不可超過 60 個字元"),
});

export type TripSearchQueryInput = z.input<typeof tripSearchQuerySchema>;
