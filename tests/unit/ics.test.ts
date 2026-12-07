import { describe, expect, it } from "vitest";
import {
  buildSafeIcsContentDisposition,
  buildTripIcsCalendar,
  escapeIcsText,
  foldIcsLine,
} from "@/lib/ics";

describe("RFC 5545 ICS calendar generator & injection defenses", () => {
  it("escapes backslashes, semicolons, commas, and CRLF newlines to prevent property injection", () => {
    const injected =
      "淺草寺; 雷門, 東京\\區\r\nBEGIN:VALARM\nACTION:PROCEDURE\rTRIGGER:-PT0M";
    const escaped = escapeIcsText(injected);

    expect(escaped).not.toContain("\r");
    expect(escaped).not.toContain("\n");
    expect(escaped).toBe(
      "淺草寺\\; 雷門\\, 東京\\\\區\\nBEGIN:VALARM\\nACTION:PROCEDURE\\nTRIGGER:-PT0M",
    );
  });

  it("folds lines exceeding 75 UTF-8 octets without corrupting multi-byte CJK characters", () => {
    const longText = `SUMMARY:${"東京淺草寺晴空塔築地市場".repeat(6)}`;
    const folded = foldIcsLine(longText);
    const segments = folded.split("\r\n");

    expect(segments.length).toBeGreaterThan(1);
    const encoder = new TextEncoder();
    for (const seg of segments) {
      expect(encoder.encode(seg).length).toBeLessThanOrEqual(75);
      // Should not contain U+FFFD replacement character when re-joined
      expect(seg).not.toContain("\uFFFD");
    }

    // Unfolding (removing \r\n + single leading space) restores original exact string
    const unfolded = folded.replace(/\r\n /g, "");
    expect(unfolded).toBe(longText);
  });

  it("sanitizes Content-Disposition filenames against CRLF, path traversal, and formula prefixes", () => {
    const malicious =
      "=cmd|' /C calc'!A0\r\nContent-Type: text/html; ../secret\"trip";
    const header = buildSafeIcsContentDisposition(malicious);

    expect(header).not.toContain("\r");
    expect(header).not.toContain("\n");
    expect(header).not.toContain("..");
    expect(header).toMatch(/^attachment; filename="[A-Za-z0-9._-]+\.ics"/);
    expect(header).toContain("filename*=UTF-8''");
    expect(header).not.toContain("filename=\"=");
    expect(decodeURIComponent(header.split("filename*=UTF-8''")[1]!)).not.toMatch(
      /^[=+\-@]/,
    );

    const normal = buildSafeIcsContentDisposition("東京五日賞櫻之旅");
    expect(normal).toContain('filename="tabi-itinerary.ics"');
    expect(normal).toContain(
      `filename*=UTF-8''${encodeURIComponent("東京五日賞櫻之旅")}.ics`,
    );
  });

  it("generates timed events (+60m default & midnight wrap), all-day VALUE=DATE events, GEO, safe URLs, and respects includeNotes", () => {
    const ics = buildTripIcsCalendar({
      calendarName: "東京春旅",
      timezone: "Asia/Tokyo",
      startDate: "2026-04-01",
      includeNotes: false,
      dtStampUtc: new Date("2026-03-01T12:00:00Z"),
      items: [
        {
          uid: "item-1",
          dayNumber: 1,
          title: "築地早餐",
          categoryLabel: "餐飲",
          startTime: "08:30",
          endTime: "10:00",
          locationName: "築地場外市場",
          address: "Tsukiji, Tokyo",
          localAddress: "東京都中央区築地4丁目",
          mapUrl: "https://maps.google.com/?q=Tsukiji",
          lat: 35.6655,
          lng: 139.7707,
          notes: "PRIVATE_SHOULD_BE_OMITTED",
        },
        {
          uid: "item-2",
          dayNumber: 1,
          title: "深夜航班抵達",
          categoryLabel: "航班",
          startTime: "23:30",
          endTime: null,
          locationName: "羽田機場",
          address: null,
          localAddress: null,
          mapUrl: "javascript:alert(1)",
          lat: null,
          lng: null,
          notes: null,
        },
        {
          uid: "item-3",
          dayNumber: 2,
          title: "代官山逛街",
          categoryLabel: "景點",
          startTime: null,
          endTime: null,
          locationName: "代官山",
          address: null,
          localAddress: null,
          mapUrl: null,
          lat: null,
          lng: null,
          notes: null,
        },
      ],
    });

    // Must use CRLF line endings
    expect(ics.endsWith("\r\n")).toBe(true);
    expect(ics).toContain("BEGIN:VCALENDAR\r\n");
    expect(ics).toContain("X-WR-TIMEZONE:Asia/Tokyo\r\n");

    const unfolded = ics.replace(/\r\n /g, "");

    // Timed event with explicit endTime
    expect(unfolded).toContain("DTSTART;TZID=Asia/Tokyo:20260401T083000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/Tokyo:20260401T100000\r\n");
    expect(unfolded).toContain("GEO:35.6655;139.7707\r\n");
    expect(unfolded).toContain("URL:https://maps.google.com/?q=Tsukiji\r\n");
    expect(unfolded).not.toContain("PRIVATE_SHOULD_BE_OMITTED");

    // Timed event without endTime at 23:30 wraps +60m to 20260402T003000
    expect(unfolded).toContain("DTSTART;TZID=Asia/Tokyo:20260401T233000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/Tokyo:20260402T003000\r\n");
    expect(unfolded).not.toContain("javascript:alert");

    // Flexible item -> all-day VALUE=DATE
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20260402\r\n");
    expect(unfolded).toContain("DTEND;VALUE=DATE:20260403\r\n");
    expect(unfolded).toContain("END:VCALENDAR\r\n");
  });

  it("exports multi-day span items with accurate end dates for both timed and all-day VEVENTs", () => {
    const ics = buildTripIcsCalendar({
      calendarName: "京都跨日住宿",
      startDate: "2026-04-01",
      timezone: "Asia/Tokyo",
      items: [
        {
          uid: "span-timed",
          dayNumber: 1,
          spanEndDayNumber: 3,
          title: "虹夕諾雅京都（Timed）",
          categoryLabel: "住宿",
          startTime: "15:00",
          endTime: "11:00",
          locationName: "嵐山",
          address: null,
          localAddress: "京都府京都市西京区嵐山元録山町11-2",
          mapUrl: null,
          lat: null,
          lng: null,
          notes: null,
        },
        {
          uid: "span-allday",
          dayNumber: 2,
          spanEndDayNumber: 4,
          title: "大阪周遊卡三日券",
          categoryLabel: "票務",
          startTime: null,
          endTime: null,
          locationName: null,
          address: null,
          localAddress: null,
          mapUrl: null,
          lat: null,
          lng: null,
          notes: null,
        },
      ],
    });

    const unfolded = ics.replace(/\r\n /g, "");
    expect(unfolded).toContain("DTSTART;TZID=Asia/Tokyo:20260401T150000\r\n");
    expect(unfolded).toContain("DTEND;TZID=Asia/Tokyo:20260403T110000\r\n");
    // All-day span Day 2 (Apr 2) -> Day 4 (Apr 4): exclusive DTEND must be Apr 5
    expect(unfolded).toContain("DTSTART;VALUE=DATE:20260402\r\n");
    expect(unfolded).toContain("DTEND;VALUE=DATE:20260405\r\n");
  });
});
