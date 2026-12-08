import { describe, expect, it } from "vitest";
import { generateBarcodeSvg } from "@/lib/barcode-svg";
import { createTicketSchema } from "@/lib/validations/ticket";
import {
  emergencyInfoSchema,
  quickLinksSchema,
} from "@/lib/validations/trip";

describe("emergency_info phone validation & tel: injection defense", () => {
  it("accepts valid international & short emergency phone numbers", () => {
    const parsed = emergencyInfoSchema.safeParse({
      insurancePolicyNumber: "TRV-2026-8899",
      insurance24hHotline: "+852 2123 4567",
      localMedicalPhone: "119",
      localPolicePhone: "110",
      consulatePhone: "(03) 3280-7811",
      dietaryRestrictionsNote: "不吃花生與甲殼類",
    });

    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data?.insurancePolicyNumber).toBe("TRV-2026-8899");
      expect(parsed.data?.insurance24hHotline).toBe("+852 2123 4567");
      expect(parsed.data?.localPolicePhone).toBe("110");
    }
  });

  it("rejects tel: scheme injection, letters, semicolons, and newlines", () => {
    expect(
      emergencyInfoSchema.safeParse({ localPolicePhone: "tel:110" }).success,
    ).toBe(false);
    expect(
      emergencyInfoSchema.safeParse({ localMedicalPhone: "119;ext=999" })
        .success,
    ).toBe(false);
    expect(
      emergencyInfoSchema.safeParse({ consulatePhone: "call-me-now" }).success,
    ).toBe(false);
    expect(
      emergencyInfoSchema.safeParse({ insurance24hHotline: "110\n*21#" })
        .success,
    ).toBe(false);
  });

  it("normalizes all-empty emergency fields to null", () => {
    const parsed = emergencyInfoSchema.safeParse({
      insurancePolicyNumber: "  ",
      localPolicePhone: "",
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toBeNull();
    }
  });
});

describe("quick_links URL protocol validation", () => {
  it("accepts valid http/https links and assigns missing ids", () => {
    const parsed = quickLinksSchema.safeParse([
      {
        title: "Visit Japan Web",
        url: "https://vjw-lp.digital.go.jp/",
        note: "入境海關申報",
      },
      {
        id: "jr-west",
        title: "JR 西日本",
        url: "http://example.com/jr",
      },
    ]);

    expect(parsed.success).toBe(true);
    if (parsed.success && parsed.data) {
      expect(parsed.data).toHaveLength(2);
      expect(parsed.data[0]?.id.length).toBeGreaterThan(5);
      expect(parsed.data[1]?.id).toBe("jr-west");
    }
  });

  it("blocks javascript:, data:, vbscript:, file:, and relative URLs", () => {
    for (const badUrl of [
      "javascript:alert(1)",
      "JAVASCRIPT:alert(document.cookie)",
      "data:text/html,<script>alert(1)</script>",
      "vbscript:msgbox(1)",
      "file:///etc/passwd",
      "/relative/path",
    ]) {
      expect(
        quickLinksSchema.safeParse([{ title: "Bad", url: badUrl }]).success,
      ).toBe(false);
    }
  });

  it("blocks unsafe flightStatusUrl inside ticket structuredMeta", () => {
    expect(
      createTicketSchema.safeParse({
        ticketType: "flight",
        title: "CX504",
        barcodeFormat: "code128",
        structuredMeta: {
          terminal: "T1",
          flightStatusUrl: "javascript:alert(1)",
        },
      }).success,
    ).toBe(false);

    expect(
      createTicketSchema.safeParse({
        ticketType: "flight",
        title: "CX504",
        barcodeFormat: "code128",
        structuredMeta: {
          terminal: "T1",
          gate: "23",
          seatNumber: "14A",
          flightStatusUrl: "https://example.com/cx504",
        },
      }).success,
    ).toBe(true);
  });
});

describe("multi-format vector SVG barcode generator", () => {
  it("generates vector SVG models for qr, code128, aztec, and pdf417", () => {
    const qr = generateBarcodeSvg("TABI-QR-2026", "qr");
    expect(qr).not.toBeNull();
    expect(qr?.format).toBe("qr");
    expect(qr?.rects.length).toBeGreaterThan(20);
    expect(qr?.svgMarkup).toContain("<svg");

    const code128 = generateBarcodeSvg("CX504-PNR888", "code128");
    expect(code128).not.toBeNull();
    expect(code128?.format).toBe("code128");
    expect(code128?.paths.length).toBeGreaterThan(0);
    expect(code128?.svgMarkup).toContain("<path");

    const aztec = generateBarcodeSvg("M1CHAN/TAIMAN ABC123", "aztec");
    expect(aztec).not.toBeNull();
    expect(aztec?.format).toBe("aztec");
    expect(aztec?.paths.length).toBeGreaterThan(0);
    expect(aztec?.svgMarkup).toContain("<svg");

    const pdf417 = generateBarcodeSvg("HOTEL-CHECKIN-90881", "pdf417");
    expect(pdf417).not.toBeNull();
    expect(pdf417?.format).toBe("pdf417");
    expect(pdf417?.paths.length).toBeGreaterThan(0);
    expect(pdf417?.svgMarkup).toContain("<svg");
  });

  it("returns null gracefully for empty or over-limit payloads", () => {
    expect(generateBarcodeSvg("   ", "code128")).toBeNull();
    expect(generateBarcodeSvg("A".repeat(1001), "pdf417")).toBeNull();
  });
});
