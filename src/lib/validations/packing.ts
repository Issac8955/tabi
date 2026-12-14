import { z } from "zod";
import { PACKING_CATEGORIES, PACKING_SCOPES } from "@/lib/constants";
import { isValidIsoDate } from "@/lib/date";

const dueDateCreateSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (!value || value.length === 0) return null;
    if (!isValidIsoDate(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "截止日期須為有效的 YYYY-MM-DD 格式",
      });
      return z.NEVER;
    }
    return value;
  });

const dueDateUpdateSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value, ctx) => {
    if (value === undefined) return undefined;
    if (value === null || value.length === 0) return null;
    if (!isValidIsoDate(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "截止日期須為有效的 YYYY-MM-DD 格式",
      });
      return z.NEVER;
    }
    return value;
  });

export const createPackingItemSchema = z.object({
  scope: z
    .enum(PACKING_SCOPES, {
      message: "可見範圍須為 personal 或 shared",
    })
    .default("shared"),
  category: z
    .enum(PACKING_CATEGORIES, {
      message: "無效的打包項目分類",
    })
    .default("general"),
  title: z
    .string()
    .trim()
    .min(1, "請輸入裝備或待辦名稱")
    .max(120, "名稱不可超過 120 個字元"),
  quantity: z
    .number({ message: "數量須為整數" })
    .int("數量須為整數")
    .min(1, "數量至少為 1")
    .max(999, "數量不可超過 999")
    .default(1),
  isTodo: z.boolean().default(false),
  assigneeUserId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  dueDate: dueDateCreateSchema,
});

export const updatePackingItemSchema = z
  .object({
    category: z
      .enum(PACKING_CATEGORIES, {
        message: "無效的打包項目分類",
      })
      .optional(),
    title: z
      .string()
      .trim()
      .min(1, "請輸入裝備或待辦名稱")
      .max(120, "名稱不可超過 120 個字元")
      .optional(),
    quantity: z
      .number({ message: "數量須為整數" })
      .int("數量須為整數")
      .min(1, "數量至少為 1")
      .max(999, "數量不可超過 999")
      .optional(),
    isChecked: z.boolean().optional(),
    isTodo: z.boolean().optional(),
    assigneeUserId: z
      .string()
      .trim()
      .optional()
      .nullable()
      .transform((value) =>
        value === undefined ? undefined : value && value.length > 0 ? value : null,
      ),
    dueDate: dueDateUpdateSchema,
    sortOrder: z.number().int().min(0).optional(),
  })
  .refine((data) => Object.values(data).some((v) => v !== undefined), {
    message: "未提供任何可更新的欄位",
  });

export const copyPackingTemplateSchema = z.object({
  sourceTripId: z.string().trim().min(1, "請選擇來源旅程"),
});

export type CreatePackingItemInput = z.input<typeof createPackingItemSchema>;
export type ParsedCreatePackingItemInput = z.output<
  typeof createPackingItemSchema
>;
export type UpdatePackingItemInput = z.input<typeof updatePackingItemSchema>;
export type ParsedUpdatePackingItemInput = z.output<
  typeof updatePackingItemSchema
>;
export type CopyPackingTemplateInput = z.input<typeof copyPackingTemplateSchema>;
