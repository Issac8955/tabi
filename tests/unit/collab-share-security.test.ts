import { describe, expect, it } from "vitest";
import {
  extractCookieFromHeader,
  hashSharePassword,
  SHARE_UNLOCK_COOKIE_NAME,
  signShareUnlockCookie,
  verifySharePassword,
  verifyShareUnlockCookie,
} from "@/lib/share-auth";
import { buildTripJsonBackupPayload } from "@/services/export";
import type { TripRecord } from "@/services/trips";

describe("PR #7 share auth & owner JSON backup security", () => {
  it("hashes share passwords with scrypt + salt and verifies cleanly", () => {
    const hash1 = hashSharePassword("tabi-secret-2026");
    const hash2 = hashSharePassword("tabi-secret-2026");

    expect(hash1.startsWith("scrypt:")).toBe(true);
    expect(hash1).not.toBe(hash2);
    expect(verifySharePassword("tabi-secret-2026", hash1)).toBe(true);
    expect(verifySharePassword("tabi-secret-2026", hash2)).toBe(true);
    expect(verifySharePassword("wrong-password", hash1)).toBe(false);
    expect(verifySharePassword("tabi-secret-2026", null)).toBe(false);
    expect(verifySharePassword("tabi-secret-2026", "malformed:hash")).toBe(false);
  });

  it("signs unlock cookies bound to passwordHash so password changes invalidate old cookies immediately", () => {
    const shareId = "share_abc_123";
    const secret = "unit-test-hmac-secret-key-32-chars";
    const hashV1 = hashSharePassword("first-pass-111");
    const cookieV1 = signShareUnlockCookie(shareId, hashV1, secret);

    expect(verifyShareUnlockCookie(cookieV1, shareId, hashV1, secret)).toBe(
      true,
    );
    expect(
      verifyShareUnlockCookie(cookieV1, "other_share_id", hashV1, secret),
    ).toBe(false);

    // Owner changes password -> hashV2 -> old cookieV1 immediately fails verification
    const hashV2 = hashSharePassword("second-pass-222");
    expect(verifyShareUnlockCookie(cookieV1, shareId, hashV2, secret)).toBe(
      false,
    );

    // Owner removes password -> verification also returns false
    expect(verifyShareUnlockCookie(cookieV1, shareId, null, secret)).toBe(false);
  });

  it("extracts named cookie from Cookie headers safely", () => {
    const header = `foo=bar; ${SHARE_UNLOCK_COOKIE_NAME}=abc123def; theme=daylight`;
    expect(extractCookieFromHeader(header, SHARE_UNLOCK_COOKIE_NAME)).toBe(
      "abc123def",
    );
    expect(extractCookieFromHeader(header, "missing")).toBeNull();
    expect(extractCookieFromHeader(null, SHARE_UNLOCK_COOKIE_NAME)).toBeNull();
  });

  it("buildTripJsonBackupPayload strips other members' private tickets and personal items", () => {
    const now = new Date("2026-12-09T00:00:00.000Z");
    const trip: TripRecord = {
      id: "trip_1",
      title: "京都行程備份",
      destination: "京都",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
      centerLat: null,
      centerLng: null,
      emergencyInfo: null,
      quickLinks: null,
      lockedFxRates: null,
      budgetLimitMinor: null,
      archivedAt: null,
      version: 2,
      createdAt: now,
      updatedAt: now,
    };

    const payload = buildTripJsonBackupPayload({
      ownerUserId: "owner_1",
      exportedAt: "2026-12-09T12:00:00.000Z",
      trip,
      days: [],
      items: [],
      pins: [],
      tickets: [
        {
          id: "t_shared",
          tripId: "trip_1",
          itineraryItemId: null,
          createdByUserId: "editor_2",
          ticketType: "train",
          visibility: "shared",
          title: "Haruka 團隊車票",
          provider: null,
          bookingReference: null,
          holderName: null,
          eventDate: null,
          eventTime: null,
          seatOrRefDetail: null,
          voucherUrl: null,
          qrPayload: null,
          barcodeFormat: "qr",
          structuredMeta: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "t_owner_priv",
          tripId: "trip_1",
          itineraryItemId: null,
          createdByUserId: "owner_1",
          ticketType: "flight",
          visibility: "private",
          title: "OWNER_PRIVATE_TICKET",
          provider: null,
          bookingReference: null,
          holderName: null,
          eventDate: null,
          eventTime: null,
          seatOrRefDetail: null,
          voucherUrl: null,
          qrPayload: null,
          barcodeFormat: "qr",
          structuredMeta: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "t_editor_priv",
          tripId: "trip_1",
          itineraryItemId: null,
          createdByUserId: "editor_2",
          ticketType: "flight",
          visibility: "private",
          title: "EDITOR_PRIVATE_TICKET_SECRET",
          provider: null,
          bookingReference: null,
          holderName: null,
          eventDate: null,
          eventTime: null,
          seatOrRefDetail: null,
          voucherUrl: null,
          qrPayload: null,
          barcodeFormat: "qr",
          structuredMeta: null,
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      packing: [
        {
          id: "p_shared",
          tripId: "trip_1",
          scope: "shared",
          ownerUserId: "editor_2",
          assigneeUserId: null,
          category: "gear",
          title: "共用轉接頭",
          quantity: 1,
          isChecked: false,
          isTodo: false,
          dueDate: null,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "p_editor_personal",
          tripId: "trip_1",
          scope: "personal",
          ownerUserId: "editor_2",
          assigneeUserId: null,
          category: "medicine",
          title: "EDITOR_PERSONAL_MEDICINE_SECRET",
          quantity: 1,
          isChecked: false,
          isTodo: false,
          dueDate: null,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      shopping: [
        {
          id: "s_owner_personal",
          tripId: "trip_1",
          ownerUserId: "owner_1",
          scope: "personal",
          title: "OWNER_PERSONAL_SHOPPING",
          targetStore: null,
          recipientName: null,
          currency: "JPY",
          budgetMinor: 1000,
          actualMinor: null,
          quantity: 1,
          taxFreeEligible: false,
          status: "planned",
          note: null,
          linkedExpenseId: null,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "s_editor_personal",
          tripId: "trip_1",
          ownerUserId: "editor_2",
          scope: "personal",
          title: "EDITOR_PERSONAL_SHOPPING_SECRET",
          targetStore: null,
          recipientName: null,
          currency: "JPY",
          budgetMinor: 2000,
          actualMinor: null,
          quantity: 1,
          taxFreeEligible: false,
          status: "planned",
          note: null,
          linkedExpenseId: null,
          sortOrder: 0,
          createdAt: now,
          updatedAt: now,
        },
      ],
      expenses: [
        {
          id: "e_group",
          tripId: "trip_1",
          itineraryItemId: null,
          kittyId: null,
          paidByUserId: "editor_2",
          createdByUserId: "editor_2",
          title: "GROUP_DINNER",
          category: "food",
          expenseDate: "2026-12-10",
          currency: "JPY",
          amountMinor: 3000,
          exchangeRateMicros: null,
          exchangeRateOverride: null,
          taxOrServiceMinor: 0,
          baseAmountMinor: 3000,
          isPersonal: false,
          splitMode: "equal",
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
        {
          id: "e_editor_personal",
          tripId: "trip_1",
          itineraryItemId: null,
          kittyId: null,
          paidByUserId: "editor_2",
          createdByUserId: "editor_2",
          title: "EDITOR_PERSONAL_EXPENSE_SECRET",
          category: "other",
          expenseDate: "2026-12-10",
          currency: "JPY",
          amountMinor: 500,
          exchangeRateMicros: null,
          exchangeRateOverride: null,
          taxOrServiceMinor: 0,
          baseAmountMinor: 500,
          isPersonal: true,
          splitMode: "equal",
          notes: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
      expensePayers: [],
      expenseSplits: [],
      settlements: [],
    });

    expect(payload.schemaVersion).toBe("2.0");
    expect(payload.sharedTickets.map((t) => t.id)).toEqual(["t_shared"]);
    expect(payload.privateTickets.map((t) => t.id)).toEqual(["t_owner_priv"]);
    expect(payload.sharedPacking.map((p) => p.id)).toEqual(["p_shared"]);
    expect(payload.personalPacking).toHaveLength(0);
    expect(payload.personalShopping.map((s) => s.id)).toEqual([
      "s_owner_personal",
    ]);
    expect(payload.expenses.map((e) => e.id)).toEqual(["e_group"]);
    expect(payload.personalExpenses).toHaveLength(0);

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain("EDITOR_PRIVATE_TICKET_SECRET");
    expect(serialized).not.toContain("EDITOR_PERSONAL_MEDICINE_SECRET");
    expect(serialized).not.toContain("EDITOR_PERSONAL_SHOPPING_SECRET");
    expect(serialized).not.toContain("EDITOR_PERSONAL_EXPENSE_SECRET");
  });
});
