import { z } from "zod";
import { PACKING_CATEGORIES, PACKING_SCOPES } from "@/lib/constants";

export const packingTemplateItemInputSchema = z.object({
  category: z
    .enum(PACKING_CATEGORIES, {
      message: "無效的打包項目分類",
    })
    .default("general"),
  name: z
    .string()
    .trim()
    .min(1, "請輸入範本項目名稱")
    .max(120, "項目名稱不可超過 120 個字元"),
  quantity: z
    .number({ message: "數量須為整數" })
    .int("數量須為整數")
    .min(1, "數量至少為 1")
    .max(999, "數量不可超過 999")
    .default(1),
  sortOrder: z.number().int().min(0).optional(),
});

const nullableDescriptionSchema = z
  .string()
  .trim()
  .max(240, "範本描述不可超過 240 個字元")
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null));

export const createPackingTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "請輸入打包範本名稱")
    .max(100, "範本名稱不可超過 100 個字元"),
  description: nullableDescriptionSchema,
  items: z
    .array(packingTemplateItemInputSchema)
    .max(200, "單一範本最多可包含 200 個項目")
    .default([]),
});

export const updatePackingTemplateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "範本名稱不可為空")
      .max(100, "範本名稱不可超過 100 個字元")
      .optional(),
    description: nullableDescriptionSchema,
    items: z
      .array(packingTemplateItemInputSchema)
      .max(200, "單一範本最多可包含 200 個項目")
      .optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.description !== undefined ||
      data.items !== undefined,
    { message: "請提供至少一項欲更新的欄位" },
  );

export const saveTripPackingAsTemplateSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "請輸入新範本名稱")
    .max(100, "範本名稱不可超過 100 個字元"),
  description: nullableDescriptionSchema,
  includeScope: z
    .enum(["all_visible", "personal", "shared"], {
      message: "匯出範圍須為 all_visible、personal 或 shared",
    })
    .default("all_visible"),
});

export const importPackingTemplateToTripSchema = z.object({
  templateId: z.string().trim().min(1, "請選擇要匯入的打包範本"),
  targetScope: z
    .enum(PACKING_SCOPES, {
      message: "匯入目標範圍須為 personal 或 shared",
    })
    .default("personal"),
});

export type CreatePackingTemplateInput = z.input<
  typeof createPackingTemplateSchema
>;
export type UpdatePackingTemplateInput = z.input<
  typeof updatePackingTemplateSchema
>;
export type SaveTripPackingAsTemplateInput = z.input<
  typeof saveTripPackingAsTemplateSchema
>;
export type ImportPackingTemplateToTripInput = z.input<
  typeof importPackingTemplateToTripSchema
>;
