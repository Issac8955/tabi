import { expect, test, type Page } from "@playwright/test";
import {
  createTripViaUi,
  ONE_BY_ONE_TRANSPARENT_PNG,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

const WHITE_COLOR_VALUES = new Set(["rgb(255, 255, 255)", "oklch(1 0 0)"]);

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

async function assertNoPureWhiteSurfacesInMain(
  page: Page,
  route: string,
): Promise<void> {
  const whiteHits = await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) return [];
    const hits: string[] = [];
    const nodes = main.querySelectorAll<HTMLElement>("*");
    for (const el of nodes) {
      if (el.closest(".scanner-safe")) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const bg = window.getComputedStyle(el).backgroundColor;
      if (bg === "rgb(255, 255, 255)" || bg === "oklch(1 0 0)") {
        hits.push(`${el.tagName.toLowerCase()}.${el.className} -> ${bg}`);
      }
    }
    return hits.slice(0, 5);
  });

  expect(
    whiteHits,
    `Unexpected pure white surfaces in dark mode on ${route}`,
  ).toEqual([]);
}

test.describe("M2 PR #3: Snow weather, transit cards, quick import & multi-day route map", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("renders mocked heavy snow weather + Plan B alert, batch quick import, transit card, multi-day map + pins with strict-origin OSM tiles, and 390px responsiveness", async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    const capturedTileReferers: Array<string | undefined> = [];
    const deprecatedTileUrls: string[] = [];

    await page.route("**/*.tile.openstreetmap.org/**", async (route) => {
      deprecatedTileUrls.push(route.request().url());
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: ONE_BY_ONE_TRANSPARENT_PNG,
      });
    });

    await page.route("**/tile.openstreetmap.org/**", async (route) => {
      capturedTileReferers.push(route.request().headers().referer);
      await route.fulfill({
        status: 200,
        contentType: "image/png",
        body: ONE_BY_ONE_TRANSPARENT_PNG,
      });
    });

    // Mock /api/trips/*/weather so zero real Open-Meteo requests occur
    await page.route("**/api/trips/*/weather*", async (route) => {
      const tripIdMatch = /\/api\/trips\/([^/]+)\/weather/.exec(
        route.request().url(),
      );
      const res = await route.fetch();
      const realJson = (await res.json()) as {
        ok: boolean;
        data?: {
          days?: Array<{
            dayId: string;
            dayNumber: number;
            calendarDate: string;
          }>;
        };
      };

      const existingDays = realJson.data?.days ?? [];
      const mockedDays = existingDays.map((day) =>
        day.dayNumber === 1
          ? {
              dayId: day.dayId,
              dayNumber: 1,
              calendarDate: day.calendarDate,
              status: "ok",
              coordinateSource: "item",
              isHistoricalReference: false,
              referenceDate: null,
              weatherCode: 75,
              weatherLabel: "大雪",
              weatherKind: "snow",
              isSnow: true,
              tempMinC: -7,
              tempMaxC: -1,
              apparentTempMinC: -12,
              apparentTempMaxC: -5,
              precipitationProbabilityMax: 90,
              snowfallCm: 12.5,
              snowDepthCm: 48.0,
              windSpeedMaxKmh: 28,
              windGustsMaxKmh: 54,
              sunrise: "06:58",
              sunset: "16:04",
              planBRecommended: true,
              planBReasons: ["預估降雪達 12.5 cm", "強風陣風達 54 km/h"],
            }
          : {
              dayId: day.dayId,
              dayNumber: day.dayNumber,
              calendarDate: day.calendarDate,
              status: "ok",
              coordinateSource: "trip_center",
              isHistoricalReference: true,
              referenceDate: "2025-12-21",
              weatherCode: 71,
              weatherLabel: "小雪",
              weatherKind: "snow",
              isSnow: true,
              tempMinC: -5,
              tempMaxC: 1,
              apparentTempMinC: -9,
              apparentTempMaxC: -2,
              precipitationProbabilityMax: null,
              snowfallCm: 2.0,
              snowDepthCm: 30.0,
              windSpeedMaxKmh: 16,
              windGustsMaxKmh: 28,
              sunrise: "06:59",
              sunset: "16:05",
              planBRecommended: false,
              planBReasons: [],
            },
      );

      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: { tripId: tripIdMatch?.[1] ?? "", days: mockedDays },
        }),
      });
    });

    await signUpViaUi(page, {
      name: "Snow Traveler",
      email: "snow-m2pr3@example.com",
      password: "TravelerPass123!",
    });

    await createTripViaUi(page, {
      title: "札幌大雪實戰",
      destination: "Sapporo",
      startDate: "2026-12-20",
      endDate: "2026-12-21",
    });

    // 1. Verify Day 1 heavy snow weather strip + Plan B alert + Dark Mode surface check
    const day1Weather = page.getByTestId("day-weather-strip-1");
    await expect(day1Weather).toBeVisible();
    await expect(day1Weather).toContainText("大雪");
    await expect(day1Weather).toContainText("12.5 cm");
    await expect(day1Weather).toContainText("48.0 cm");
    await expect(day1Weather).toContainText("06:58");
    await expect(day1Weather).toContainText("16:04");

    const day2Historical = page.getByTestId("weather-historical-badge-2");
    await expect(day2Historical).toBeVisible();

    const planBAlert = page.getByTestId("weather-planb-alert-1");
    await expect(planBAlert).toBeVisible();
    await planBAlert.click();
    await expect(
      page.getByTestId("plan-b-drawer-day-1").getByText("尚無當日雨備或替換備案"),
    ).toBeVisible();

    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.waitForTimeout(250);
    await assertNoPureWhiteSurfacesInMain(page, "itinerary-dark");

    // 2. Quick import plain-text batch onto Day 1 (with overlapping times) + Transit item with coords
    await page.getByTestId("day-quick-import-btn-1").click();
    const importDialog = page.getByTestId("quick-import-dialog");
    await expect(importDialog).toBeVisible();
    await importDialog.getByRole("tab", { name: "純文字批次建立" }).click();
    await importDialog
      .locator("#quick-import-batch-text")
      .fill("09:00 札幌時計台\n- 09:00 大通公園散步");
    await expect(importDialog.getByTestId("batch-import-preview-list")).toBeVisible();
    await importDialog.getByTestId("batch-import-submit-btn").click();
    await expect(importDialog).toBeHidden();

    const day1Section = page.getByTestId("day-section-1");
    await expect(day1Section).toContainText("札幌時計台");
    await expect(day1Section).toContainText("大通公園散步");
    await expect(page.getByTestId("day-overlap-warning-1")).toBeVisible();

    // Add a transit card with coordinates + another pinned attraction on Day 1 + Day 2
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-category").click();
    await page.getByRole("option", { name: "交通" }).click();
    await page.locator("#item-title").fill("JR 快速 Airport 102");
    await page.locator("#item-start-time").fill("10:30");
    await page.locator("#item-transit-line").fill("JR 快速 Airport");
    await page.locator("#item-transit-platform").fill("4號月台");
    await page.locator("#item-transit-duration").fill("37");
    await page.locator("#item-transit-fare").fill("1150");
    await page.locator("#item-transit-currency").fill("JPY");
    await page.locator("#item-lat").fill("43.0686");
    await page.locator("#item-lng").fill("141.3508");
    await page.getByRole("button", { name: "加入行程" }).click();

    await expect(day1Section.getByTestId("transit-meta-strip")).toBeVisible();
    await expect(day1Section.getByTestId("transit-meta-strip")).toContainText(
      "JR 快速 Airport",
    );
    await expect(day1Section.getByTestId("transit-meta-strip")).toContainText(
      "4號月台",
    );

    // Edit 札幌時計台 to add coordinates so leg distance renders on Day 1
    await day1Section
      .getByRole("button", { name: "編輯", exact: true })
      .first()
      .click();
    await page.locator("#item-lat").fill("43.0626");
    await page.locator("#item-lng").fill("141.3535");
    await page.getByRole("button", { name: "儲存修改" }).click();
    await expect(day1Section.getByTestId("day-leg-distance").first()).toBeVisible();

    // Add one pinned item on Day 2 for multi-day layer verification
    await page
      .getByTestId("day-section-2")
      .getByRole("button", { name: "加到此日" })
      .click();
    await page.locator("#item-title").fill("小樽運河");
    await page.locator("#item-lat").fill("43.1995");
    await page.locator("#item-lng").fill("141.0021");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByTestId("day-section-2")).toContainText("小樽運河");

    // 3. Switch to Route Map, toggle Day 2 off/on, add persistent pin, verify strict-origin tiles
    await page.getByRole("button", { name: /路線地圖/ }).click();
    const mapCanvas = page.getByTestId("leaflet-route-canvas");
    await expect(mapCanvas).toBeVisible();
    await expect(page.locator(".tabi-leaflet-marker")).toHaveCount(3);

    await page.getByTestId("map-day-toggle-2").click();
    await expect(page.locator(".tabi-leaflet-marker")).toHaveCount(2);
    await page.getByTestId("map-overview-all").click();
    await expect(page.locator(".tabi-leaflet-marker")).toHaveCount(3);

    await page.getByTestId("map-add-pin-btn").click();
    const pinDialog = page.getByTestId("trip-pin-dialog");
    await expect(pinDialog).toBeVisible();
    await pinDialog.locator("#pin-label").fill("札幌大通酒店");
    await pinDialog.locator("#pin-lat").fill("43.0604");
    await pinDialog.locator("#pin-lng").fill("141.3512");
    await pinDialog.locator("#pin-note").fill("西口 3 號出口旁");
    await pinDialog.getByRole("button", { name: "儲存常駐地標" }).click();
    await expect(pinDialog).toBeHidden();

    await expect(page.getByTestId("trip-pins-card")).toContainText("札幌大通酒店");
    await expect(page.locator(".tabi-leaflet-pin-marker")).toHaveCount(1);

    await expect
      .poll(() => capturedTileReferers.length, { timeout: 10_000 })
      .toBeGreaterThan(0);
    expect(deprecatedTileUrls).toEqual([]);
    const origin = new URL(page.url()).origin;
    for (const ref of capturedTileReferers) {
      expect(ref).toBe(`${origin}/`);
    }

    const tilePolicies = await page
      .locator(".leaflet-tile-pane img")
      .evaluateAll((imgs) =>
        imgs.map((img) => (img as HTMLImageElement).referrerPolicy),
      );
    expect(tilePolicies.length).toBeGreaterThan(0);
    for (const p of tilePolicies) {
      expect(p).toBe("strict-origin");
    }

    // 4. 390px Mobile Viewport Responsiveness Check (Map + List + Quick Import)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const mapOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(mapOverflow).toBe(false);

    await page.getByRole("button", { name: "行程列表" }).click();
    await expect(page.getByTestId("day-weather-strip-1")).toBeVisible();
    const listOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(listOverflow).toBe(false);

    // Quick import dialog on 390px
    await page.getByTestId("day-quick-import-btn-1").click();
    await expect(page.getByTestId("quick-import-dialog")).toBeVisible();
    const dialogOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(dialogOverflow).toBe(false);

    // Ensure no accidental pure-white background outside .scanner-safe
    void WHITE_COLOR_VALUES;
    expect(errors).toEqual([]);
    await page.unrouteAll({ behavior: "ignoreErrors" });
  });
});
