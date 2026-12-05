import { expect, test } from "@playwright/test";
import {
  createTripViaUi,
  mockOpenStreetMapTiles,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("OpenStreetMap + Leaflet daily route map view", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("renders Leaflet container and pinned markers cleanly with mocked OSM tiles", async ({
    page,
  }) => {
    const pageErrors: Error[] = [];
    page.on("pageerror", (error) => {
      pageErrors.push(error);
    });

    await mockOpenStreetMapTiles(page);

    await signUpViaUi(page, {
      name: "Map Traveler",
      email: "map-owner@example.com",
      password: "TravelerPass123!",
    });

    await createTripViaUi(page, {
      title: "東京路線測試",
      destination: "Tokyo",
    });

    // Add a pinned itinerary item with coordinates
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("淺草寺");
    await page.locator("#item-lat").fill("35.7148");
    await page.locator("#item-lng").fill("139.7967");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("淺草寺")).toBeVisible();

    // Switch to Route Map view
    await page.getByRole("button", { name: /路線地圖/ }).click();

    const mapCanvas = page.getByTestId("leaflet-route-canvas");
    await expect(mapCanvas).toBeVisible();
    await expect(mapCanvas).toHaveClass(/leaflet-container/);
    await expect(page.locator(".tabi-leaflet-marker")).toHaveCount(1);
    expect(pageErrors).toEqual([]);
  });
});
