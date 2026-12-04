import { describe, expect, it } from "vitest";
import { buildGoogleMapsUrl, isSafeHttpUrl } from "@/lib/maps";

describe("maps URL safety & Google Maps URL builder", () => {
  it("accepts only http:// and https:// URLs and rejects dangerous schemes", () => {
    expect(isSafeHttpUrl("https://maps.google.com/?q=Tokyo")).toBe(true);
    expect(isSafeHttpUrl("http://maps.example.com/place/1")).toBe(true);

    expect(isSafeHttpUrl("javascript:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("JAVASCRIPT:alert(1)")).toBe(false);
    expect(isSafeHttpUrl("data:text/html,<script>alert(1)</script>")).toBe(
      false,
    );
    expect(isSafeHttpUrl("ftp://example.com/file")).toBe(false);
    expect(isSafeHttpUrl("not a url")).toBe(false);
    expect(isSafeHttpUrl("")).toBe(false);
  });

  it("uses validated mapUrl directly when provided", () => {
    expect(
      buildGoogleMapsUrl({
        mapUrl: "https://maps.app.goo.gl/abc123",
        localAddress: "東京都台東区浅草2-3-1",
        address: "Asakusa, Tokyo",
        locationName: "淺草寺",
      }),
    ).toBe("https://maps.app.goo.gl/abc123");
  });

  it("falls back to free Google Maps search URL prioritizing localAddress > address > locationName", () => {
    expect(
      buildGoogleMapsUrl({
        mapUrl: "javascript:alert(1)",
        localAddress: "東京都台東区浅草2-3-1",
        address: "Asakusa, Tokyo",
        locationName: "淺草寺",
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=%E6%9D%B1%E4%BA%AC%E9%83%BD%E5%8F%B0%E6%9D%B1%E5%8C%BA%E6%B5%85%E8%8D%892-3-1",
    );

    expect(
      buildGoogleMapsUrl({
        mapUrl: null,
        localAddress: null,
        address: "Asakusa, Tokyo",
        locationName: "淺草寺",
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=Asakusa%2C%20Tokyo",
    );

    expect(
      buildGoogleMapsUrl({
        mapUrl: null,
        localAddress: "  ",
        address: "",
        locationName: "淺草寺",
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=%E6%B7%BA%E8%8D%89%E5%AF%BA",
    );

    expect(
      buildGoogleMapsUrl({
        mapUrl: null,
        localAddress: null,
        address: null,
        locationName: null,
      }),
    ).toBeNull();
  });
});
