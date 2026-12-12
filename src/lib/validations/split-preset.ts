import { z } from "zod";

const memberWeightSchema = z.object({
  userId: z.string().trim().min(1, "無效的成員編號"),
  weight: z
    .number({ message: "比例權重須為數字" })
    .finite("比例權重數值無效")
    .positive("比例權重必須大於 0")
    .max(10_000, "比例權重超出上限"),
});

export const createSplitPresetSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "請輸入分帳模板名稱")
      .max(80, "分帳模板名稱不可超過 80 個字元"),
    splitMode: z
      .enum(["equal", "ratio", "exact"], {
        message: "分帳模式須為 equal、ratio 或 exact",
      })
      .default("equal"),
    memberWeights: z
      .array(memberWeightSchema)
      .min(1, "分帳模板至少須包含一位成員")
      .max(100, "分帳模板成員不可超過 100 人"),
  })
  .superRefine((data, ctx) => {
    const seen = new Set<string>();
    for (const item of data.memberWeights) {
      if (seen.has(item.userId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["memberWeights"],
          message: "分帳模板不可包含重複成員",
        });
        return;
      }
      seen.add(item.userId);
    }
  });

export const updateSplitPresetSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, "請輸入分帳模板名稱")
      .max(80, "分帳模板名稱不可超過 80 個字元")
      .optional(),
    splitMode: z
      .enum(["equal", "ratio", "exact"], {
        message: "分帳模式須為 equal、ratio 或 exact",
      })
      .optional(),
    memberWeights: z
      .array(memberWeightSchema)
      .min(1, "分帳模板至少須包含一位成員")
      .max(100, "分帳模板成員不可超過 100 人")
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (!data.memberWeights) return;
    const seen = new Set<string>();
    for (const item of data.memberWeights) {
      if (seen.has(item.userId)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["memberWeights"],
          message: "分帳模板不可包含重複成員",
        });
        return;
      }
      seen.add(item.userId);
    }
  });

export type CreateSplitPresetInput = z.input<typeof createSplitPresetSchema>;
export type UpdateSplitPresetInput = z.input<typeof updateSplitPresetSchema>;
