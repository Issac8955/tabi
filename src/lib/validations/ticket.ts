import { z } from "zod";
import { TICKET_TYPES, TICKET_VISIBILITIES } from "@/lib/constants";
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
    "QR 碼內容不可超過 1000 個字元",
  ),
  notes: nullableTrimmedString(2000, "備註不可超過 2000 個字元"),
});

export const createTicketSchema = ticketBaseSchema;
export const updateTicketSchema = ticketBaseSchema;

export type CreateTicketInput = z.input<typeof createTicketSchema>;
export type UpdateTicketInput = z.input<typeof updateTicketSchema>;
export type ParsedTicketInput = z.output<typeof createTicketSchema>;
