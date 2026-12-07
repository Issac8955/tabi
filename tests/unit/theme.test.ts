import { describe, expect, it } from "vitest";
import {
  buildThemeCookieString,
  buildThemeInitScript,
  parseThemePreference,
  readThemeFromCookieHeader,
  resolveTheme,
  THEME_COOKIE_MAX_AGE,
  THEME_COOKIE_NAME,
  THEME_PREFERENCES,
  THEME_STORAGE_KEY,
} from "@/lib/theme";

describe("theme engine pure helpers", () => {
  it("defines expected constants and 3-state preferences", () => {
    expect(THEME_COOKIE_NAME).toBe("tabi_theme");
    expect(THEME_STORAGE_KEY).toBe("tabi:theme");
    expect(THEME_COOKIE_MAX_AGE).toBe(31536000);
    expect(THEME_PREFERENCES).toEqual(["system", "light", "dark"]);
  });

  it("parses valid preferences and falls back to 'system' for invalid input", () => {
    expect(parseThemePreference("system")).toBe("system");
    expect(parseThemePreference("light")).toBe("light");
    expect(parseThemePreference("dark")).toBe("dark");
    expect(parseThemePreference("  DARK  ")).toBe("dark");
    expect(parseThemePreference("Light")).toBe("light");

    expect(parseThemePreference(null)).toBe("system");
    expect(parseThemePreference(undefined)).toBe("system");
    expect(parseThemePreference("")).toBe("system");
    expect(parseThemePreference("midnight")).toBe("system");
    expect(parseThemePreference(123)).toBe("system");
    expect(parseThemePreference({})).toBe("system");
  });

  it("resolves theme accurately across all combinations", () => {
    expect(resolveTheme("light", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("dark", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("system", true)).toBe("dark");
  });

  it("builds safe device-only cookie strings and sanitizes invalid values", () => {
    expect(buildThemeCookieString("dark")).toBe(
      "tabi_theme=dark; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(buildThemeCookieString("light")).toBe(
      "tabi_theme=light; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(buildThemeCookieString("system")).toBe(
      "tabi_theme=system; Path=/; Max-Age=31536000; SameSite=Lax",
    );
    expect(
      buildThemeCookieString("evil; Path=/admin" as unknown as "system"),
    ).toBe("tabi_theme=system; Path=/; Max-Age=31536000; SameSite=Lax");
  });

  it("reads tabi_theme from raw Cookie header strings safely", () => {
    expect(readThemeFromCookieHeader(null)).toBe("system");
    expect(readThemeFromCookieHeader(undefined)).toBe("system");
    expect(readThemeFromCookieHeader("")).toBe("system");
    expect(readThemeFromCookieHeader("other_tabi_theme=dark")).toBe("system");
    expect(
      readThemeFromCookieHeader("foo=1; tabi_theme=dark; bar=2"),
    ).toBe("dark");
    expect(
      readThemeFromCookieHeader("foo=1; tabi_theme=light%20; bar=2"),
    ).toBe("light");
    expect(
      readThemeFromCookieHeader("tabi_theme=%E0%A4%A; foo=1"),
    ).toBe("system");
    expect(
      readThemeFromCookieHeader("tabi_theme=invalid_value"),
    ).toBe("system");
  });

  it("generates an anti-FOUC inline init script referencing storage, cookie, and media query", () => {
    const script = buildThemeInitScript();
    expect(script.length).toBeGreaterThan(50);
    expect(script).toContain(THEME_COOKIE_NAME);
    expect(script).toContain(THEME_STORAGE_KEY);
    expect(script).toContain("prefers-color-scheme: dark");
    expect(script).toContain("classList.toggle");
  });
});
