import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { buildLoginRedirectUrl } from "@/middleware";

describe("PWA manifest and service worker rules", () => {
  it("returns valid Tabi boarding pass manifest without dev copy", () => {
    const data = manifest();

    expect(data.name).toBe("Tabi｜旅遊行程與票務中樞");
    expect(data.short_name).toBe("Tabi 旅本");
    expect(data.start_url).toBe("/trips");
    expect(data.scope).toBe("/");
    expect(data.display).toBe("standalone");
    expect(data.background_color).toBe("#F7F5F0");
    expect(data.theme_color).toBe("#181715");

    const icons = data.icons ?? [];
    expect(icons.some((icon) => icon.src === "/icon/192" && icon.sizes === "192x192")).toBe(true);
    expect(icons.some((icon) => icon.src === "/icon/512" && icon.sizes === "512x512")).toBe(true);

    const serialized = JSON.stringify(data);
    expect(serialized).not.toMatch(/Phase\s*\d|Beta|TODO|FIXME/i);
  });

  it("provides static favicon.ico and /offline page", () => {
    const rootDir = process.cwd();
    const faviconPath = path.join(rootDir, "public", "favicon.ico");
    const offlinePagePath = path.join(rootDir, "src", "app", "offline", "page.tsx");

    expect(fs.existsSync(faviconPath)).toBe(true);
    expect(fs.statSync(faviconPath).size).toBeGreaterThan(0);
    expect(fs.existsSync(offlinePagePath)).toBe(true);
  });

  it("enforces strict whitelist and CLEAR_TABI_CACHES in public/sw.js", () => {
    const swPath = path.join(process.cwd(), "public", "sw.js");
    expect(fs.existsSync(swPath)).toBe(true);

    const swCode = fs.readFileSync(swPath, "utf8");
    expect(swCode).toContain("tabi-cache-v1.3.0");
    expect(swCode).toContain("tabi-shell-v1.3.0");
    expect(swCode).toContain('request.method !== "GET"');
    expect(swCode).toContain("url.origin !== self.location.origin");
    expect(swCode).toContain('"/api/"');
    expect(swCode).toContain('"/invite"');
    expect(swCode).toContain('"/offline"');
    expect(swCode).toContain("CLEAR_TABI_CACHES");
  });

  it("middleware helper exports safely alongside offline routes", () => {
    const url = buildLoginRedirectUrl("https://tabi.example.com", "/offline", "");
    expect(url.searchParams.get("next")).toBe("/offline");
  });
});
