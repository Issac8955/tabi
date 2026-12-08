import { describe, expect, it, vi } from "vitest";
import {
  extractPlaceNameFromGoogleMapsUrl,
  parsePlainTextItineraryLines,
} from "@/lib/import-parser";
import { MAX_BATCH_IMPORT_ITEMS } from "@/lib/validations/itinerary";
import {
  isBlockedIpAddress,
  resolveGoogleMapsUrl,
} from "@/services/import";

describe("Google Maps SSRF guard & quick import parser", () => {
  it("blocks private, loopback, link-local, multicast and IPv4-mapped IPv6 addresses", () => {
    expect(isBlockedIpAddress("127.0.0.1")).toBe(true);
    expect(isBlockedIpAddress("10.0.0.1")).toBe(true);
    expect(isBlockedIpAddress("172.16.0.1")).toBe(true);
    expect(isBlockedIpAddress("192.168.1.1")).toBe(true);
    expect(isBlockedIpAddress("169.254.169.254")).toBe(true);
    expect(isBlockedIpAddress("0.0.0.0")).toBe(true);
    expect(isBlockedIpAddress("::1")).toBe(true);
    expect(isBlockedIpAddress("fc00::1")).toBe(true);
    expect(isBlockedIpAddress("fe80::1")).toBe(true);
    expect(isBlockedIpAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isBlockedIpAddress("::ffff:7f00:1")).toBe(true);
    expect(isBlockedIpAddress("142.250.190.46")).toBe(false);
    expect(isBlockedIpAddress("2404:6800:4012:1::200e")).toBe(false);
  });

  it("rejects non-HTTPS URLs and non-allowlisted domains", async () => {
    await expect(
      resolveGoogleMapsUrl("http://maps.app.goo.gl/abc"),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await expect(
      resolveGoogleMapsUrl("https://evil.example.com/maps/@35.6,139.7"),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    await expect(
      resolveGoogleMapsUrl("https://127.0.0.1/maps"),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("blocks short URLs whose DNS resolves to private/loopback/metadata IPs", async () => {
    for (const privateIp of ["127.0.0.1", "169.254.169.254", "10.0.0.1", "::1"]) {
      const lookupMock = vi
        .fn()
        .mockResolvedValue([{ address: privateIp, family: privateIp.includes(":") ? 6 : 4 }]);
      const fetchMock = vi.fn();

      await expect(
        resolveGoogleMapsUrl("https://maps.app.goo.gl/test123", {
          lookupHost: lookupMock,
          fetchFn: fetchMock as unknown as typeof fetch,
        }),
      ).rejects.toMatchObject({
        code: "VALIDATION_ERROR",
      });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  });

  it("enforces max 3 redirect hops and rejects redirects to disallowed hosts", async () => {
    const publicLookup = vi
      .fn()
      .mockResolvedValue([{ address: "142.250.190.46", family: 4 }]);

    const tooManyRedirectsFetch = vi.fn().mockImplementation(async () => {
      return new Response(null, {
        status: 302,
        headers: { location: "https://maps.app.goo.gl/next" },
      });
    });

    await expect(
      resolveGoogleMapsUrl("https://maps.app.goo.gl/loop", {
        lookupHost: publicLookup,
        fetchFn: tooManyRedirectsFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });

    const evilRedirectFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: { location: "https://internal.corp.local/secret" },
      }),
    );

    await expect(
      resolveGoogleMapsUrl("https://maps.app.goo.gl/ssrf", {
        lookupHost: publicLookup,
        fetchFn: evilRedirectFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    });
  });

  it("extracts coordinates & place name across redirects and handles Consent pages gracefully", async () => {
    const publicLookup = vi
      .fn()
      .mockResolvedValue([{ address: "142.250.190.46", family: 4 }]);

    const redirectFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: {
          location:
            "https://www.google.com/maps/place/%E6%9C%AD%E5%B9%8C%E6%99%82%E8%A8%88%E5%8F%B0/@43.0626,141.3535,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d43.06256!4d141.35348",
        },
      }),
    );

    const resolved = await resolveGoogleMapsUrl("https://maps.app.goo.gl/sapporo", {
      lookupHost: publicLookup,
      fetchFn: redirectFetch as unknown as typeof fetch,
    });

    expect(resolved).toMatchObject({
      resolved: true,
      placeName: "札幌時計台",
      lat: 43.06256,
      lng: 141.35348,
    });

    const consentFetch = vi.fn().mockResolvedValue(
      new Response(null, {
        status: 302,
        headers: {
          location: "https://consent.google.com/m?continue=https://maps.google.com",
        },
      }),
    );

    const consentResult = await resolveGoogleMapsUrl(
      "https://maps.app.goo.gl/consent-test",
      {
        lookupHost: publicLookup,
        fetchFn: consentFetch as unknown as typeof fetch,
      },
    );
    expect(consentResult.resolved).toBe(false);
    if (!consentResult.resolved) {
      expect(consentResult.reason).toBe("consent_blocked");
    }
  });

  it("extracts place names from various Google Maps URL formats", () => {
    expect(
      extractPlaceNameFromGoogleMapsUrl(
        "https://www.google.com/maps/place/Sapporo+Clock+Tower/@43.0626,141.3535,15z",
      ),
    ).toBe("Sapporo Clock Tower");
    expect(
      extractPlaceNameFromGoogleMapsUrl(
        "https://maps.google.com/?q=Otaru+Canal",
      ),
    ).toBe("Otaru Canal");
    expect(
      extractPlaceNameFromGoogleMapsUrl(
        "https://maps.google.com/?q=43.0626,141.3535",
      ),
    ).toBeNull();
  });

  it("parses plain-text itinerary lines with bullets, time ranges, full-width spaces, and 30-item cap", () => {
    const parsed = parsePlainTextItineraryLines(
      [
        "09:00 札幌時計台",
        "- 12:30 湯咖哩 Garaku",
        "1. [14:00-16:30] 白色戀人公園",
        "・ 18:00　札幌格蘭大飯店 Check-in",
        "• JR 新幹線前往函館",
        "   ",
      ].join("\n"),
    );

    expect(parsed.exceedsLimit).toBe(false);
    expect(parsed.items).toEqual([
      {
        title: "札幌時計台",
        category: "attraction",
        startTime: "09:00",
        endTime: null,
      },
      {
        title: "湯咖哩 Garaku",
        category: "food",
        startTime: "12:30",
        endTime: null,
      },
      {
        title: "白色戀人公園",
        category: "attraction",
        startTime: "14:00",
        endTime: "16:30",
      },
      {
        title: "札幌格蘭大飯店 Check-in",
        category: "lodging",
        startTime: "18:00",
        endTime: null,
      },
      {
        title: "JR 新幹線前往函館",
        category: "transit",
        startTime: null,
        endTime: null,
      },
    ]);

    const overLimit = parsePlainTextItineraryLines(
      Array.from({ length: 35 }, (_, i) => `10:00 景點 ${i + 1}`).join("\n"),
    );
    expect(overLimit.exceedsLimit).toBe(true);
    expect(overLimit.totalValidLines).toBe(35);
    expect(overLimit.items).toHaveLength(MAX_BATCH_IMPORT_ITEMS);
  });
});
