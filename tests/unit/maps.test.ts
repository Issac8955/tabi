import { describe, expect, it } from "vitest";
import {
  buildGoogleMapsUrl,
  formatCoordinates,
  isSafeHttpUrl,
  isValidCoordinates,
  parseCoordinatesFromGoogleMapsUrl,
} from "@/lib/maps";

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

  it("falls back to coordinates in buildGoogleMapsUrl only when text location fields are empty", () => {
    expect(
      buildGoogleMapsUrl({
        mapUrl: null,
        localAddress: null,
        address: null,
        locationName: null,
        lat: 35.714765,
        lng: 139.796655,
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=35.714765%2C139.796655",
    );

    expect(
      buildGoogleMapsUrl({
        mapUrl: null,
        localAddress: null,
        address: null,
        locationName: "淺草寺",
        lat: 35.714765,
        lng: 139.796655,
      }),
    ).toBe(
      "https://www.google.com/maps/search/?api=1&query=%E6%B7%BA%E8%8D%89%E5%AF%BA",
    );
  });

  it("validates and formats coordinates cleanly", () => {
    expect(isValidCoordinates(35.714765, 139.796655)).toBe(true);
    expect(isValidCoordinates(-90, 180)).toBe(true);
    expect(isValidCoordinates(90, -180)).toBe(true);
    expect(isValidCoordinates(91, 139.7)).toBe(false);
    expect(isValidCoordinates(35.7, 181)).toBe(false);
    expect(isValidCoordinates(Number.NaN, 139.7)).toBe(false);
    expect(isValidCoordinates(null, 139.7)).toBe(false);
    expect(isValidCoordinates(35.7, undefined)).toBe(false);

    expect(formatCoordinates(35.714765123, 139.796655987)).toBe(
      "35.71477, 139.79666",
    );
  });

  it("extracts coordinates from Google Maps & OpenStreetMap URLs while rejecting unsafe/short links", () => {
    // Prefers exact !3d / !4d pin over viewport @lat,lng
    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://www.google.com/maps/place/Senso-ji/@35.7100,139.7900,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d35.714765!4d139.796655",
      ),
    ).toEqual({ lat: 35.714765, lng: 139.796655 });

    // Viewport @lat,lng including negative coordinates
    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://www.google.com/maps/@-33.8567844,151.2152967,17z",
      ),
    ).toEqual({ lat: -33.8567844, lng: 151.2152967 });

    // Query parameters: q, query, ll, center, destination
    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://maps.google.com/?q=35.7148,139.7967",
      ),
    ).toEqual({ lat: 35.7148, lng: 139.7967 });

    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://www.google.com/maps/search/?api=1&query=35.6586%2C139.7454",
      ),
    ).toEqual({ lat: 35.6586, lng: 139.7454 });

    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://www.google.com/maps/dir/?api=1&destination=25.033964,121.564468",
      ),
    ).toEqual({ lat: 25.033964, lng: 121.564468 });

    // OpenStreetMap formats
    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://www.openstreetmap.org/#map=16/35.7148/139.7967",
      ),
    ).toEqual({ lat: 35.7148, lng: 139.7967 });

    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://www.openstreetmap.org/?mlat=35.7148&mlon=139.7967#map=16/35.7148/139.7967",
      ),
    ).toEqual({ lat: 35.7148, lng: 139.7967 });

    // Unsafe schemes, out-of-range, short links, and non-URLs return null
    expect(parseCoordinatesFromGoogleMapsUrl("javascript:alert(1)")).toBeNull();
    expect(
      parseCoordinatesFromGoogleMapsUrl("data:text/html,35.7148,139.7967"),
    ).toBeNull();
    expect(
      parseCoordinatesFromGoogleMapsUrl("https://maps.app.goo.gl/abc123"),
    ).toBeNull();
    expect(
      parseCoordinatesFromGoogleMapsUrl(
        "https://maps.google.com/?q=95.0,139.7",
      ),
    ).toBeNull();
    expect(parseCoordinatesFromGoogleMapsUrl("not a url")).toBeNull();
  });
});
