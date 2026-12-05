import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("trip CRUD, itinerary timeline, wishlist voting, DnD reorder & today view", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("persists itinerary creation, wishlist voting, DnD reorder across reload, and renders Today View", async ({
    page,
  }) => {
    await signUpViaUi(page, {
      name: "Itinerary Traveler",
      email: "itinerary-owner@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京櫻花行",
      destination: "Tokyo",
      startDate: "2026-04-10",
      endDate: "2026-04-12",
    });

    // Add first Day 1 item
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("淺草寺雷門");
    await page.locator("#item-local-address").fill("東京都台東区浅草2-3-1");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("淺草寺雷門")).toBeVisible();

    // Add second Day 1 item
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("晴空塔展望台");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("晴空塔展望台")).toBeVisible();

    // Add wishlist item
    await page.getByRole("button", { name: "新增靈感" }).click();
    await page.locator("#item-title").fill("築地場外市場");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("築地場外市場")).toBeVisible();

    // Toggle wishlist vote and wait for Server Action POST
    const voteBtn = page.getByRole("button", {
      name: /為 築地場外市場 投票/,
    });
    await Promise.all([
      page.waitForResponse((res) => res.request().method() === "POST"),
      voteBtn.click(),
    ]);
    await expect(
      page.getByRole("button", { name: /為 築地場外市場 投票（目前 1 票）/ }),
    ).toBeVisible();

    // Verify initial Day 1 order: 淺草寺雷門 -> 晴空塔展望台
    const day1Section = page.locator("#day-1");
    const day1Cards = day1Section.getByTestId("itinerary-stub-card");
    await expect(day1Cards).toHaveCount(2);
    await expect(day1Cards.nth(0)).toContainText("淺草寺雷門");
    await expect(day1Cards.nth(1)).toContainText("晴空塔展望台");

    // Drag first item's handle onto second card to swap order
    const firstHandle = day1Cards.nth(0).getByTestId("itinerary-drag-handle");
    const secondCard = day1Cards.nth(1);
    await firstHandle.scrollIntoViewIfNeeded();
    await secondCard.scrollIntoViewIfNeeded();

    const handleBox = await firstHandle.boundingBox();
    const targetBox = await secondCard.boundingBox();
    if (!handleBox || !targetBox) {
      throw new Error("Missing bounding boxes for drag and drop");
    }

    const startX = handleBox.x + handleBox.width / 2;
    const startY = handleBox.y + handleBox.height / 2;
    const endX = targetBox.x + targetBox.width / 2;
    const endY = targetBox.y + targetBox.height * 0.75;

    await page.mouse.move(startX, startY);
    await page.mouse.down();
    await page.mouse.move(startX, startY + 12, { steps: 4 });
    await page.mouse.move(endX, endY, { steps: 14 });
    await page.waitForTimeout(150);
    await Promise.all([
      page.waitForResponse((res) => res.request().method() === "POST"),
      page.mouse.up(),
    ]);

    // Reload page and confirm both DnD order and wishlist vote persisted in PostgreSQL
    await page.reload();
    const reloadedDay1Cards = page
      .locator("#day-1")
      .getByTestId("itinerary-stub-card");
    await expect(reloadedDay1Cards.nth(0)).toContainText("晴空塔展望台");
    await expect(reloadedDay1Cards.nth(1)).toContainText("淺草寺雷門");
    await expect(
      page.getByRole("button", { name: /為 築地場外市場 投票（目前 1 票）/ }),
    ).toBeVisible();

    // Verify Today View renders cleanly
    await page.goto(`/trips/${tripId}/today`);
    await expect(page.getByText("TABI · TODAY VIEW")).toBeVisible();
    await expect(page.getByText("東京櫻花行")).toBeVisible();
  });
});
