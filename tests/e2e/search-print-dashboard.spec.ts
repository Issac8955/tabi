import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

function addDaysUtc(base: Date, offsetDays: number): string {
  const shifted = new Date(base.getTime() + offsetDays * 86_400_000);
  return shifted.toISOString().slice(0, 10);
}

test.describe("M2 PR #8: In-trip Cmd+K search, customizable print view & /trips dashboard grouping", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("supports Cmd+K & mobile search jump, privacy-safe customizable @media print view, and /trips ongoing/upcoming/archived grouping + filters at 390px", async ({
    page,
  }) => {
    await page.route("https://api.open-meteo.com/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ daily: { time: [] } }),
      });
    });

    await page.route("https://api.frankfurter.dev/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          base: "HKD",
          date: "2026-12-09",
          rates: { JPY: 20 },
        }),
      });
    });

    await signUpViaUi(page, {
      name: "Search Tester",
      email: "pr8-user@example.com",
      password: "TravelerPass123!",
    });

    const today = new Date();
    const ongoingStart = addDaysUtc(today, -1);
    const ongoingEnd = addDaysUtc(today, 2);

    // 1. Create Ongoing trip, Upcoming (2028) trip, and Archived (2024) trip
    const ongoingTripId = await createTripViaUi(page, {
      title: "東京進行中實測",
      destination: "Tokyo",
      startDate: ongoingStart,
      endDate: ongoingEnd,
    });

    await page.goto("/trips");
    await createTripViaUi(page, {
      title: "北海道未來行程",
      destination: "Sapporo",
      startDate: "2028-02-10",
      endDate: "2028-02-14",
    });

    await page.goto("/trips");
    await createTripViaUi(page, {
      title: "首爾已歸檔回憶",
      destination: "Seoul",
      startDate: "2024-05-01",
      endDate: "2024-05-04",
    });

    // Verify /trips dashboard grouping & year/keyword filters
    await page.goto("/trips");
    await expect(page.getByTestId("trips-section-ongoing")).toContainText(
      "東京進行中實測",
    );
    await expect(page.getByTestId("trip-ongoing-badge")).toContainText("旅途中");
    await expect(page.getByTestId("trips-section-upcoming")).toContainText(
      "北海道未來行程",
    );
    await expect(page.getByTestId("trip-countdown-badge")).toContainText("D-");
    await expect(page.getByTestId("trips-section-archived")).toContainText(
      "首爾已歸檔回憶",
    );

    await page.getByTestId("year-chip-2028").click();
    await expect(page.getByTestId("trips-section-upcoming")).toBeVisible();
    await expect(page.getByTestId("trips-section-ongoing")).toHaveCount(0);
    await page.getByTestId("year-chip-all").click();

    await page.getByTestId("trips-search-input").fill("Sapporo");
    await expect(page.getByText("北海道未來行程")).toBeVisible();
    await expect(page.getByText("東京進行中實測")).toHaveCount(0);
    await page.getByTestId("trips-search-input").fill("");

    // Check 390px mobile responsiveness on /trips
    await page.setViewportSize({ width: 390, height: 844 });
    const tripsOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(tripsOverflow).toBe(false);

    // 2. Seed shared & private records on ongoing trip for Search & Print E2E
    await page.request.post(`/api/trips/${ongoingTripId}/items`, {
      data: {
        status: "wishlist",
        category: "attraction",
        title: "東京鐵塔夜景",
      },
    });

    await page.request.post(`/api/trips/${ongoingTripId}/tickets`, {
      data: {
        ticketType: "train",
        visibility: "shared",
        title: "共用新幹線電子票",
        bookingReference: "SHINKANSEN77",
      },
    });

    await page.request.post(`/api/trips/${ongoingTripId}/tickets`, {
      data: {
        ticketType: "flight",
        visibility: "private",
        title: "PRIVATE_BOARDING_SECRET",
      },
    });

    // Get current user ID via members API so group + personal expenses pass strict schema
    const membersRes = await page.request.get(
      `/api/trips/${ongoingTripId}/members`,
    );
    const membersJson = (await membersRes.json()) as {
      data: { members: Array<{ userId: string }> };
    };
    const myUserId = membersJson.data.members[0]!.userId;

    await page.request.post(`/api/trips/${ongoingTripId}/expenses`, {
      data: {
        title: "團體壽司聚餐",
        category: "food",
        expenseDate: ongoingStart,
        paidByUserId: myUserId,
        currency: "HKD",
        amountMinor: 25000,
        splitMode: "equal",
        isPersonal: false,
        splits: [{ userId: myUserId }],
      },
    });

    await page.request.post(`/api/trips/${ongoingTripId}/expenses`, {
      data: {
        title: "PERSONAL_PRIVATE_GIFT",
        category: "shopping",
        expenseDate: ongoingStart,
        paidByUserId: myUserId,
        currency: "HKD",
        amountMinor: 9900,
        splitMode: "equal",
        isPersonal: true,
        splits: [{ userId: myUserId }],
      },
    });

    const emergencyRes = await page.request.patch(
      `/api/trips/${ongoingTripId}/emergency`,
      {
        data: {
          emergencyInfo: {
            insurancePolicyNumber: "POL-PRINT-999",
          },
          quickLinks: [],
        },
      },
    );
    expect(emergencyRes.status()).toBe(200);

    // 3. Test 390px search trigger + keyboard Cmd+K search & jump
    await page.goto(`/trips/${ongoingTripId}`);
    const navOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(navOverflow).toBe(false);

    // Mobile magnifying glass button opens top-aligned search dialog cleanly
    await page.getByTestId("trip-search-trigger").click();
    await expect(page.getByTestId("trip-search-dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("trip-search-dialog")).toBeHidden();

    // Switch back to desktop viewport & test Control+k keyboard shortcut + search result jump
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.keyboard.press("Control+k");
    await expect(page.getByTestId("trip-search-dialog")).toBeVisible();

    await page.getByTestId("trip-search-input").fill("SHINKANSEN77");
    const firstResult = page.getByTestId("trip-search-result-item").first();
    await expect(firstResult).toContainText("共用新幹線電子票");
    await firstResult.click();

    await page.waitForURL((url) =>
      url.pathname.endsWith(`/trips/${ongoingTripId}/tickets`),
    );
    await expect(page.getByText("共用新幹線電子票")).toBeVisible();

    // 4. Test Customizable Print View defaults (Decision 8.2), live toggles & @media print white paper
    await page.goto(`/trips/${ongoingTripId}/print`);

    await expect(
      page.getByTestId("print-toggle-private-tickets"),
    ).not.toBeChecked();
    await expect(
      page.getByTestId("print-toggle-personal-expenses"),
    ).not.toBeChecked();
    await expect(page.getByText("PRIVATE_BOARDING_SECRET")).toHaveCount(0);
    await expect(page.getByText("PERSONAL_PRIVATE_GIFT")).toHaveCount(0);

    // Emergency info default ON -> toggle OFF then ON
    await expect(page.getByTestId("print-section-emergency")).toBeVisible();
    await page.getByTestId("print-toggle-emergency").uncheck();
    await expect(page.getByTestId("print-section-emergency")).toHaveCount(0);
    await page.getByTestId("print-toggle-emergency").check();
    await expect(page.getByTestId("print-section-emergency")).toBeVisible();

    // Group settlement default OFF -> toggle ON
    await expect(
      page.getByTestId("print-section-group-settlement"),
    ).toHaveCount(0);
    await page.getByTestId("print-toggle-group-settlement").check();
    await expect(
      page.getByTestId("print-section-group-settlement"),
    ).toBeVisible();

    // Dark mode + @media print MUST force white background & hide controls bar
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    await page.emulateMedia({ media: "print" });
    const controlsDisplay = await page
      .getByTestId("print-controls-bar")
      .evaluate((el) => window.getComputedStyle(el).display);
    expect(controlsDisplay).toBe("none");

    const printBg = await page.evaluate(
      () => window.getComputedStyle(document.body).backgroundColor,
    );
    expect(printBg).toBe("rgb(255, 255, 255)");
    await page.emulateMedia({ media: "screen" });
  });
});
