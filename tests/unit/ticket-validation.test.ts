import { describe, expect, it } from "vitest";
import {
  createTicketSchema,
  updateTicketSchema,
} from "@/lib/validations/ticket";

describe("ticket vault Zod validation schemas", () => {
  it("accepts valid shared & private tickets and normalizes blank optional strings to null", () => {
    const parsed = createTicketSchema.safeParse({
      ticketType: "flight",
      visibility: "private",
      title: "  國泰航空 CX504  ",
      itineraryItemId: "  ",
      provider: "  Cathay Pacific  ",
      bookingReference: "  ABC123 ",
      holderName: "",
      eventDate: "2026-05-01",
      eventTime: "09:15",
      seatOrRefDetail: "  14A · T1  ",
      voucherUrl: "https://www.cathaypacific.com/manage-booking",
      qrPayload: "M1TEST/PASSENGER   ABC123 HKGNRT",
      notes: "   ",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.title).toBe("國泰航空 CX504");
      expect(parsed.data.provider).toBe("Cathay Pacific");
      expect(parsed.data.bookingReference).toBe("ABC123");
      expect(parsed.data.holderName).toBeNull();
      expect(parsed.data.itineraryItemId).toBeNull();
      expect(parsed.data.notes).toBeNull();
      expect(parsed.data.visibility).toBe("private");
    }

    expect(
      updateTicketSchema.safeParse({
        ticketType: "lodging",
        title: "東京飯店入住憑證",
      }).success,
    ).toBe(true);
  });

  it("rejects dangerous voucherUrl protocols, oversized URLs/QR payloads, and invalid date/time/enums", () => {
    expect(
      createTicketSchema.safeParse({
        ticketType: "attraction",
        title: "XSS voucher",
        voucherUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "attraction",
        title: "Data URI voucher",
        voucherUrl: "data:text/html,<script>alert(1)</script>",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "attraction",
        title: "VBScript voucher",
        voucherUrl: "vbscript:msgbox(1)",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "flight",
        title: "Bad date",
        eventDate: "2026-02-30",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "flight",
        title: "Bad time 24:00",
        eventTime: "24:00",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "flight",
        title: "Bad time 9:30",
        eventTime: "9:30",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "cruise",
        title: "Invalid type",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "other",
        visibility: "public",
        title: "Invalid visibility",
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "other",
        title: "Too long QR",
        qrPayload: "x".repeat(1001),
      }).success,
    ).toBe(false);
  });
});
