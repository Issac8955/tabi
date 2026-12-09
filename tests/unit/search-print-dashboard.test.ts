import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRINT_SHEET_OPTIONS,
  parsePrintOptionsFromSearchParams,
  serializePrintOptionsToQuery,
} from "@/lib/print-options";
import {
  classifyTripTimeline,
  groupAndFilterTrips,
} from "@/lib/trips-dashboard";
import { tripSearchQuerySchema } from "@/lib/validations/search";

describe("PR #8 Trips dashboard timeline classification & print defaults", () => {
  it("classifies ongoing, upcoming (ascending + D-N countdown), and archived (descending) trips", () => {
    const now = new Date("2026-12-09T04:00:00.000Z"); // 2026-12-09 12:00 Asia/Taipei
    const sampleTrips = [
      {
        id: "old_1",
        title: "2025 春日首爾",
        destination: "Seoul",
        startDate: "2025-04-01",
        endDate: "2025-04-05",
        timezone: "Asia/Seoul",
      },
      {
        id: "future_far",
        title: "2027 北海道雪祭",
        destination: "Sapporo",
        startDate: "2027-02-05",
        endDate: "2027-02-10",
        timezone: "Asia/Tokyo",
      },
      {
        id: "now_trip",
        title: "東京冬季漫步",
        destination: "Tokyo",
        startDate: "2026-12-08",
        endDate: "2026-12-12",
        timezone: "Asia/Tokyo",
      },
      {
        id: "future_near",
        title: "台北聖誕快閃",
        destination: "Taipei",
        startDate: "2026-12-21",
        endDate: "2026-12-23",
        timezone: "Asia/Taipei",
      },
      {
        id: "old_2",
        title: "2026 暑假大阪",
        destination: "Osaka",
        startDate: "2026-07-10",
        endDate: "2026-07-15",
        timezone: "Asia/Tokyo",
      },
    ];

    expect(classifyTripTimeline(sampleTrips[2]!, now)).toEqual({
      bucket: "ongoing",
      daysUntilStart: 0,
    });
    expect(classifyTripTimeline(sampleTrips[3]!, now)).toEqual({
      bucket: "upcoming",
      daysUntilStart: 12,
    });

    const grouped = groupAndFilterTrips(sampleTrips, { now });
    expect(grouped.availableYears).toEqual(["2027", "2026", "2025"]);
    expect(grouped.ongoing.map((t) => t.id)).toEqual(["now_trip"]);
    expect(grouped.upcoming.map((t) => t.id)).toEqual([
      "future_near",
      "future_far",
    ]);
    expect(grouped.upcoming[0]?.daysUntilStart).toBe(12);
    expect(grouped.archived.map((t) => t.id)).toEqual(["old_2", "old_1"]);

    const byYear2027 = groupAndFilterTrips(sampleTrips, {
      year: "2027",
      now,
    });
    expect(byYear2027.totalFilteredCount).toBe(1);
    expect(byYear2027.upcoming.map((t) => t.id)).toEqual(["future_far"]);

    const byQuery = groupAndFilterTrips(sampleTrips, {
      query: "osaka",
      now,
    });
    expect(byQuery.totalFilteredCount).toBe(1);
    expect(byQuery.archived.map((t) => t.id)).toEqual(["old_2"]);
  });

  it("enforces privacy-safe print defaults (private tickets and personal expenses OFF)", () => {
    expect(DEFAULT_PRINT_SHEET_OPTIONS).toEqual({
      showTimeline: true,
      showSpanBanners: true,
      showEmergency: true,
      showSharedTickets: true,
      showPlanB: false,
      showSharedPacking: false,
      showGroupSettlement: false,
      showPrivateTickets: false,
      showPersonalExpenses: false,
    });

    const parsedDefault = parsePrintOptionsFromSearchParams({});
    expect(parsedDefault).toEqual(DEFAULT_PRINT_SHEET_OPTIONS);
    expect(parsedDefault.showPrivateTickets).toBe(false);
    expect(parsedDefault.showPersonalExpenses).toBe(false);

    const customized = parsePrintOptionsFromSearchParams({
      settlement: "1",
      emergency: "0",
      privateTickets: "true",
    });
    expect(customized.showGroupSettlement).toBe(true);
    expect(customized.showEmergency).toBe(false);
    expect(customized.showPrivateTickets).toBe(true);
    expect(customized.showPersonalExpenses).toBe(false);

    const qs = serializePrintOptionsToQuery(customized);
    expect(qs).toContain("settlement=1");
    expect(qs).toContain("emergency=0");
    expect(qs).toContain("privateTickets=1");
    expect(qs).not.toContain("personalExpenses=");
  });

  it("validates trip search query length bounds", () => {
    expect(tripSearchQuerySchema.safeParse({ q: "  " }).success).toBe(false);
    expect(
      tripSearchQuerySchema.safeParse({ q: "a".repeat(61) }).success,
    ).toBe(false);
    expect(
      tripSearchQuerySchema.parse({ q: "  Haruka  " }).q,
    ).toBe("Haruka");
  });
});
