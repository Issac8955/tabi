import { expect, test, type Page } from "@playwright/test";
import {
  createTripViaUi,
  ONE_BY_ONE_TRANSPARENT_PNG,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

interface CapturedTileRequest {
  url: string;
  referer: string | undefined;
}

async function interceptAndRecordOsmTiles(page: Page): Promise<{
  tileRequests: CapturedTileRequest[];
  deprecatedSubdomainUrls: string[];
}> {
  const tileRequests: CapturedTileRequest[] = [];
  const deprecatedSubdomainUrls: string[] = [];

  await page.route("**/*.tile.openstreetmap.org/**", async (route) => {
    deprecatedSubdomainUrls.push(route.request().url());
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: ONE_BY_ONE_TRANSPARENT_PNG,
    });
  });

  await page.route("**/tile.openstreetmap.org/**", async (route) => {
    const headers = route.request().headers();
    tileRequests.push({
      url: route.request().url(),
      referer: headers.referer,
    });
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: ONE_BY_ONE_TRANSPARENT_PNG,
    });
  });

  return { tileRequests, deprecatedSubdomainUrls };
}

test.describe("OpenStreetMap tile Referrer-Policy regression after /invite and /share", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("sends strict-origin Referer without invite/share token leakage on OSM tiles", async ({
    browser,
    page,
  }) => {
    await signUpViaUi(page, {
      name: "Route Host",
      email: "osm-ref-host@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京圖磚 Referer 測試",
      destination: "Tokyo",
      startDate: "2026-06-10",
      endDate: "2026-06-12",
    });

    // Add a pinned itinerary item
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("東京車站");
    await page.locator("#item-lat").fill("35.6812");
    await page.locator("#item-lng").fill("139.7671");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("東京車站")).toBeVisible();

    // Generate invite link + public share link
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();
    const inviteToken = new URL(inviteUrl).pathname.split("/").pop() ?? "";
    expect(inviteToken.length).toBeGreaterThan(5);

    await page.getByRole("button", { name: "啟用唯讀公開分享" }).click();
    const previewLink = page.getByRole("link", { name: "開啟預覽" });
    await expect(previewLink).toBeVisible();
    const sharePath = await previewLink.getAttribute("href");
    if (!sharePath) {
      throw new Error("Expected public share URL");
    }
    const shareToken = sharePath.split("/").pop() ?? "";
    expect(shareToken.length).toBeGreaterThan(5);

    // Flow A: User B joins via /invite/[token] and opens Route Map (including dark mode filter check)
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    const captureB = await interceptAndRecordOsmTiles(pageB);

    await signUpViaUi(pageB, {
      name: "Invited Traveler",
      email: "osm-ref-invitee@example.com",
      password: "TravelerPass123!",
    });

    const inviteResponse = await pageB.goto(inviteUrl);
    expect(inviteResponse?.headers()["referrer-policy"]).toBe("strict-origin");

    await pageB.getByRole("button", { name: "確認加入此旅程" }).click();
    await pageB.waitForURL((url) => url.pathname === `/trips/${tripId}`, {
      timeout: 15_000,
    });

    await pageB.getByRole("button", { name: /路線地圖/ }).click();
    const mapCanvasB = pageB.getByTestId("leaflet-route-canvas");
    await expect(mapCanvasB).toBeVisible();
    await pageB.waitForSelector(".leaflet-container");

    await expect
      .poll(() => captureB.tileRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    expect(captureB.deprecatedSubdomainUrls).toEqual([]);

    const originB = new URL(pageB.url()).origin;
    for (const req of captureB.tileRequests) {
      expect(req.referer).toBe(`${originB}/`);
      expect(req.referer).not.toContain("/invite/");
      expect(req.referer).not.toContain(inviteToken);
    }

    const tileReferrerPoliciesB = await pageB
      .locator(".leaflet-tile-pane img")
      .evaluateAll((imgs) =>
        imgs.map((img) => (img as HTMLImageElement).referrerPolicy),
      );
    expect(tileReferrerPoliciesB.length).toBeGreaterThan(0);
    for (const policy of tileReferrerPoliciesB) {
      expect(policy).toBe("strict-origin");
    }

    // Verify Night Flight CSS filter applies strictly to .leaflet-tile-pane, not .leaflet-marker-pane
    await pageB
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(pageB.locator("html")).toHaveClass(/\bdark\b/);

    const mapFilters = await pageB.evaluate(() => {
      const tilePane = document.querySelector(".leaflet-tile-pane");
      const markerPane = document.querySelector(".leaflet-marker-pane");
      return {
        tileFilter: tilePane ? window.getComputedStyle(tilePane).filter : "",
        markerFilter: markerPane
          ? window.getComputedStyle(markerPane).filter
          : "",
      };
    });
    expect(mapFilters.tileFilter).toContain("invert");
    expect(mapFilters.markerFilter).toBe("none");

    await contextB.close();

    // Flow B: User C visits /share/[token], clones trip, and opens Route Map on cloned trip
    const contextC = await browser.newContext();
    const pageC = await contextC.newPage();
    const captureC = await interceptAndRecordOsmTiles(pageC);

    await signUpViaUi(pageC, {
      name: "Share Cloner",
      email: "osm-ref-cloner@example.com",
      password: "TravelerPass123!",
    });

    const shareResponse = await pageC.goto(sharePath);
    expect(shareResponse?.headers()["referrer-policy"]).toBe("strict-origin");

    await pageC.locator("#clone-start-date").fill("2026-08-01");
    await pageC.getByRole("button", { name: "一鍵複製到我的旅程" }).click();
    await pageC.waitForURL(/\/trips\/[^/]+$/, { timeout: 15_000 });
    expect(new URL(pageC.url()).pathname).not.toBe(`/trips/${tripId}`);

    await pageC.getByRole("button", { name: /路線地圖/ }).click();
    await expect(pageC.getByTestId("leaflet-route-canvas")).toBeVisible();
    await pageC.waitForSelector(".leaflet-container");

    await expect
      .poll(() => captureC.tileRequests.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    expect(captureC.deprecatedSubdomainUrls).toEqual([]);

    const originC = new URL(pageC.url()).origin;
    for (const req of captureC.tileRequests) {
      expect(req.referer).toBe(`${originC}/`);
      expect(req.referer).not.toContain("/share/");
      expect(req.referer).not.toContain(shareToken);
    }

    const tileReferrerPoliciesC = await pageC
      .locator(".leaflet-tile-pane img")
      .evaluateAll((imgs) =>
        imgs.map((img) => (img as HTMLImageElement).referrerPolicy),
      );
    expect(tileReferrerPoliciesC.length).toBeGreaterThan(0);
    for (const policy of tileReferrerPoliciesC) {
      expect(policy).toBe("strict-origin");
    }

    await contextC.close();
  });
});
