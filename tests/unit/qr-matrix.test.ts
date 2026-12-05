import { describe, expect, it } from "vitest";
import { buildQrMatrix, resolveTicketCheckinCode } from "@/lib/qr-matrix";

describe("QR matrix & ticket check-in code helpers", () => {
  it("builds a valid square QR module grid for check-in payloads", () => {
    const matrix = buildQrMatrix("CX504-ABC123");
    expect(matrix).not.toBeNull();
    expect(matrix!.size).toBeGreaterThanOrEqual(21);
    expect(matrix!.cells).toHaveLength(matrix!.size * matrix!.size);
    expect(matrix!.cells.some(Boolean)).toBe(true);
    expect(matrix!.cells.some((c) => !c)).toBe(true);
  });

  it("returns null for blank or oversized QR payloads", () => {
    expect(buildQrMatrix("")).toBeNull();
    expect(buildQrMatrix("   ")).toBeNull();
    expect(buildQrMatrix("A".repeat(1001))).toBeNull();
  });

  it("resolves check-in code prioritizing qrPayload over bookingReference", () => {
    expect(
      resolveTicketCheckinCode({
        qrPayload: "  QR-9988  ",
        bookingReference: "PNR-1122",
      }),
    ).toBe("QR-9988");

    expect(
      resolveTicketCheckinCode({
        qrPayload: "  ",
        bookingReference: "  PNR-1122 ",
      }),
    ).toBe("PNR-1122");

    expect(
      resolveTicketCheckinCode({
        qrPayload: null,
        bookingReference: null,
      }),
    ).toBeNull();
  });
});
