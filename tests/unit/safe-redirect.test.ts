import { describe, expect, it } from "vitest";
import { resolveSafeNextPath } from "@/lib/safe-redirect";

describe("resolveSafeNextPath (open-redirect prevention)", () => {
  it("allows valid relative app paths including invite links and query params", () => {
    expect(resolveSafeNextPath("/trips")).toBe("/trips");
    expect(resolveSafeNextPath("/invite/abc_123-XYZ")).toBe(
      "/invite/abc_123-XYZ",
    );
    expect(resolveSafeNextPath("/trips/trip_1/settings?tab=members")).toBe(
      "/trips/trip_1/settings?tab=members",
    );
  });

  it("rejects protocol-relative, external URLs, backslash tricks, and javascript URIs", () => {
    expect(resolveSafeNextPath("//evil.com")).toBe("/trips");
    expect(resolveSafeNextPath("https://evil.com/phish")).toBe("/trips");
    expect(resolveSafeNextPath("http://evil.com")).toBe("/trips");
    expect(resolveSafeNextPath("/\\evil.com")).toBe("/trips");
    expect(resolveSafeNextPath("javascript:alert(1)")).toBe("/trips");
    expect(resolveSafeNextPath("trips/no-leading-slash")).toBe("/trips");
    expect(resolveSafeNextPath("")).toBe("/trips");
    expect(resolveSafeNextPath(undefined)).toBe("/trips");
    expect(resolveSafeNextPath(null)).toBe("/trips");
  });
});
