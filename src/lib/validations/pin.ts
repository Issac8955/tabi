import { z } from "zod";
import { TRIP_PIN_CATEGORIES } from "@/lib/constants";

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

const tripPinBaseSchema = z.object({
  label: z
    .string()
    .trim()
    .min(1, "請輸入地標名稱")
    .max(80, "地標名稱不可超過 80 個字元"),
  category: z
    .enum(TRIP_PIN_CATEGORIES, {
      message: "無效的地標分類",
    })
    .optional()
    .default("other"),
  lat: z
    .number({ message: "緯度須為數字" })
    .finite("緯度數值無效")
    .min(-90, "緯度須介於 -90 至 90")
    .max(90, "緯度須介於 -90 至 90"),
  lng: z
    .number({ message: "經度須為數字" })
    .finite("經度數值無效")
    .min(-180, "經度須介於 -180 至 180")
    .max(180, "經度須介於 -180 至 180"),
  note: nullableTrimmedString(300, "地標備註不可超過 300 個字元"),
});

export const createTripPinSchema = tripPinBaseSchema;
export const updateTripPinSchema = tripPinBaseSchema;

export type CreateTripPinInput = z.input<typeof createTripPinSchema>;
export type UpdateTripPinInput = z.input<typeof updateTripPinSchema>;
export type ParsedTripPinInput = z.output<typeof createTripPinSchema>;
