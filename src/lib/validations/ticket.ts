import { z } from "zod";
import type { TicketStructuredMeta } from "@/db/schema";
import {
  BARCODE_FORMATS,
  TICKET_TYPES,
  TICKET_VISIBILITIES,
} from "@/lib/constants";
import { isValidIsoDate } from "@/lib/date";
import { isSafeHttpUrl } from "@/lib/maps";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function nullableTrimmedString(maxLength: number, maxErrorMessage: string) {
  return z
    .string()
    .trim()
    .max(maxLength, maxErrorMessage)
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null));
}

export const ticketStructuredMetaSchema = z
  .object({
    terminal: nullableTrimmedString(40, "航廈不可超過 40 個字元"),
    gate: nullableTrimmedString(40, "閘口／月台不可超過 40 個字元"),
    seatNumber: nullableTrimmedString(40, "座位號碼不可超過 40 個字元"),
    baggageAllowance: nullableTrimmedString(80, "行李額度不可超過 80 個字元"),
    pnrNumber: nullableTrimmedString(40, "PNR 訂位代號不可超過 40 個字元"),
    flightStatusUrl: z
      .string()
      .trim()
      .max(2048, "航班動態網址不可超過 2048 個字元")
      .optional()
      .nullable()
      .transform((value) => (value && value.length > 0 ? value : null))
      .refine(
        (value) => value === null || isSafeHttpUrl(value),
        "航班動態網址僅允許 http:// 或 https:// 網址",
      ),
    bookingReference: nullableTrimmedString(80, "訂房編號不可超過 80 個字元"),
    selfCheckInCode: nullableTrimmedString(120, "大門／自助入住密碼不可超過 120 個字元"),
    checkInTime: nullableTrimmedString(40, "入住時間不可超過 40 個字元"),
    checkOutTime: nullableTrimmedString(40, "退房時間不可超過 40 個字元"),
    luggageRule: nullableTrimmedString(240, "行李寄存指引不可超過 240 個字元"),
  })
  .transform((meta): TicketStructuredMeta | null => {
    const entries = Object.entries(meta).filter(
      ([, v]) => v !== null && v !== undefined && v !== "",
    );
    if (entries.length === 0) {
      return null;
    }
    return Object.fromEntries(entries) as TicketStructuredMeta;
  });

export function sanitizeStructuredMeta(
  raw: TicketStructuredMeta | null | undefined,
): TicketStructuredMeta | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const parsed = ticketStructuredMetaSchema.safeParse({
    ...raw,
    flightStatusUrl:
      typeof raw.flightStatusUrl === "string" && isSafeHttpUrl(raw.flightStatusUrl)
        ? raw.flightStatusUrl
        : null,
  });
  return parsed.success ? parsed.data : null;
}

const ticketBaseSchema = z.object({
  ticketType: z.enum(TICKET_TYPES, {
    message: "無效的票證類型",
  }),
  visibility: z
    .enum(TICKET_VISIBILITIES, {
      message: "可見範圍須為 shared 或 private",
    })
    .default("shared"),
  title: z
    .string()
    .trim()
    .min(1, "請輸入票證名稱")
    .max(120, "票證名稱不可超過 120 個字元"),
  itineraryItemId: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null)),
  provider: nullableTrimmedString(120, "供應商名稱不可超過 120 個字元"),
  bookingReference: nullableTrimmedString(80, "訂位代號不可超過 80 個字元"),
  holderName: nullableTrimmedString(100, "持有人姓名不可超過 100 個字元"),
  eventDate: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine(
      (value) => value === null || isValidIsoDate(value),
      "日期格式須為 YYYY-MM-DD",
    ),
  eventTime: z
    .string()
    .trim()
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine(
      (value) => value === null || TIME_PATTERN.test(value),
      "時間格式須為 HH:mm（例如 09:30）",
    ),
  seatOrRefDetail: nullableTrimmedString(
    120,
    "座位／月台或航廈明細不可超過 120 個字元",
  ),
  voucherUrl: z
    .string()
    .trim()
    .max(2048, "憑證網址不可超過 2048 個字元")
    .optional()
    .nullable()
    .transform((value) => (value && value.length > 0 ? value : null))
    .refine(
      (value) => value === null || isSafeHttpUrl(value),
      "憑證網址僅允許 http:// 或 https:// 網址",
    ),
  qrPayload: nullableTrimmedString(
    1000,
    "QR ／條碼內容不可超過 1000 個字元",
  ),
  barcodeFormat: z
    .enum(BARCODE_FORMATS, {
      message: "不支援的條碼格式（僅限 qr / code128 / aztec / pdf417）",
    })
    .default("qr"),
  structuredMeta: ticketStructuredMetaSchema
    .optional()
    .nullable()
    .transform((value) => value ?? null),
  notes: nullableTrimmedString(2000, "備註不可超過 2000 個字元"),
});

export const createTicketSchema = ticketBaseSchema;
export const updateTicketSchema = ticketBaseSchema;

export type CreateTicketInput = z.input<typeof createTicketSchema>;
export type UpdateTicketInput = z.input<typeof updateTicketSchema>;
export type ParsedTicketInput = z.output<typeof createTicketSchema>;
