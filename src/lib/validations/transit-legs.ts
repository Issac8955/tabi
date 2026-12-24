import { z } from "zod";
import { TRANSIT_LEG_MODES } from "@/db/schema";
import { parseHhMmToMinutes } from "@/lib/schedule-shift";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function nullableTrimmedString(maxLength: number, maxErrorMessage: string) {
  return z
    .string()
    .trim()
    .max(maxLength, maxErrorMessage)
    .optional()
    .nullable()
    .transform((value) => {
      if (!value) {
        return null;
      }
      return value.length > 0 ? value : null;
    });
}

const nullableTimeSchema = z
  .string()
  .trim()
  .optional()
  .nullable()
  .transform((value) => (value && value.length > 0 ? value : null))
  .refine(
    (value) => value === null || TIME_PATTERN.test(value),
    "時間格式須為 HH:MM（24 小時制，例如 09:30）",
  );

export const upsertTransitLegSchema = z
  .object({
    fromItemId: z.string().trim().min(1, "缺少出發行程項目識別碼"),
    toItemId: z.string().trim().min(1, "缺少抵達行程項目識別碼"),
    mode: z
      .enum(TRANSIT_LEG_MODES, {
        message: "無效的交通方式",
      })
      .optional()
      .default("transit"),
    lineName: nullableTrimmedString(120, "路線／班次名稱不可超過 120 個字元"),
    platform: nullableTrimmedString(60, "月台／乘車處不可超過 60 個字元"),
    departureStation: nullableTrimmedString(
      120,
      "上車站名不可超過 120 個字元",
    ),
    departureStationLocal: nullableTrimmedString(
      120,
      "當地原文上車站名不可超過 120 個字元",
    ),
    arrivalStation: nullableTrimmedString(120, "落車站名不可超過 120 個字元"),
    arrivalStationLocal: nullableTrimmedString(
      120,
      "當地原文落車站名不可超過 120 個字元",
    ),
    plannedDepartureTime: nullableTimeSchema,
    plannedArrivalTime: nullableTimeSchema,
    backupDepartureTime: nullableTimeSchema,
    backupArrivalTime: nullableTimeSchema,
    estimatedMinutes: z
      .number({ message: "預計交通分鐘數須為整數" })
      .int("預計交通分鐘數須為整數")
      .min(1, "預計交通分鐘數必須大於 0")
      .max(1440, "預計交通分鐘數不可超過 1440 分鐘")
      .optional()
      .nullable()
      .transform((value) => value ?? null),
    fareNote: nullableTrimmedString(100, "車費／IC卡備註不可超過 100 個字元"),
    note: nullableTrimmedString(300, "轉乘備註不可超過 300 個字元"),
  })
  .superRefine((data, ctx) => {
    if (data.fromItemId === data.toItemId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["toItemId"],
        message: "出發站與抵達站不可為同一個行程項目",
      });
    }

    if (data.plannedDepartureTime && data.plannedArrivalTime) {
      const depMin = parseHhMmToMinutes(data.plannedDepartureTime);
      const arrMin = parseHhMmToMinutes(data.plannedArrivalTime);
      if (depMin !== null && arrMin !== null && arrMin < depMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["plannedArrivalTime"],
          message: "預定抵達時間不可早於預定出發時間",
        });
      }
    }

    if (data.backupDepartureTime && data.backupArrivalTime) {
      const depMin = parseHhMmToMinutes(data.backupDepartureTime);
      const arrMin = parseHhMmToMinutes(data.backupArrivalTime);
      if (depMin !== null && arrMin !== null && arrMin < depMin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["backupArrivalTime"],
          message: "備用班次抵達時間不可早於備用出發時間",
        });
      }
    }
  });

const optionalVersion = z
  .number({ message: "版本號須為正整數" })
  .int("版本號須為正整數")
  .min(1, "版本號須為正整數")
  .optional();

const optionalVersionMap = z
  .record(z.string().min(1), z.number().int().min(1))
  .optional();

export const applyBackupTransitLegSchema = z.object({
  expectedTripVersion: optionalVersion,
  expectedDayVersion: optionalVersion,
  expectedItemVersions: optionalVersionMap,
  expectedVersions: optionalVersionMap,
  shiftFollowing: z.boolean().optional().default(true),
});

export type UpsertTransitLegInput = z.input<typeof upsertTransitLegSchema>;
export type ParsedUpsertTransitLegInput = z.output<
  typeof upsertTransitLegSchema
>;
export type ApplyBackupTransitLegInput = z.input<
  typeof applyBackupTransitLegSchema
>;
export type ParsedApplyBackupTransitLegInput = z.output<
  typeof applyBackupTransitLegSchema
>;
