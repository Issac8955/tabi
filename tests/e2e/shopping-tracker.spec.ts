import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("M2 PR #6: Shopping & proxy-buying tracker + idempotent expense conversion", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("handles proxy-buying personal conversion, shared group conversion with persistence & jump link, and 390px mobile responsiveness", async ({
    browser,
    page,
  }) => {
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

    await page.route("**/api/trips/*/fx-rates*", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: {
            baseCurrency: "HKD",
            lockedRates: {},
            liveRatesToBase: { JPY: 0.05 },
            liveDate: "2026-12-09",
            liveUnavailable: false,
          },
        }),
      });
    });

    await signUpViaUi(page, {
      name: "Alice Owner",
      email: "alice-shop@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京購物實測",
      destination: "Tokyo",
      startDate: "2026-12-09",
      endDate: "2026-12-11",
    });

    // Invite Bob so shared group split has 2 members
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await signUpViaUi(bobPage, {
      name: "Bob Companion",
      email: "bob-shop@example.com",
      password: "TravelerPass123!",
    });
    await bobPage.goto(inviteUrl);
    await bobPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bobPage.waitForURL((url) => url.pathname === `/trips/${tripId}`);
    await bobContext.close();

    // Go to Shopping tab
    await page.goto(`/trips/${tripId}/shopping`);

    // 1. Add proxy-buying item in shared tab ("幫阿妹買藥妝", recipientName "阿妹", Tax-Free, JPY 5000)
    await page.getByTestId("shopping-scope-shared").click();
    await page.getByTestId("add-shopping-item-btn").click();
    await page.locator("#shopping-title").fill("幫阿妹買藥妝");
    await page.locator("#shopping-store").fill("唐吉訶德新宿");
    await page.locator("#shopping-recipient").fill("阿妹");
    await page.locator("#shopping-actual").fill("5000");
    await page.getByTestId("shopping-tax-free-toggle").check();
    await page.getByRole("button", { name: "加入購物清單" }).click();

    await expect(page.getByText("幫阿妹買藥妝")).toBeVisible();
    await expect(page.getByText("Tax-Free")).toBeVisible();
    await expect(page.getByText("代購：阿妹")).toBeVisible();

    // Mark purchased & click "轉入分帳" -> verify Rule 6.1 pre-checks "純個人記帳"
    await page.getByRole("button", { name: "已買", exact: true }).first().click();
    await page.locator('[data-testid^="shopping-convert-btn-"]').first().click();

    const convertDialog = page.getByTestId("convert-shopping-dialog");
    await expect(convertDialog).toBeVisible();
    await expect(
      convertDialog.getByTestId("convert-personal-toggle"),
    ).toBeChecked();
    await convertDialog.getByTestId("confirm-convert-btn").click();
    await expect(convertDialog).toBeHidden();

    await expect(
      page.locator('[data-testid^="shopping-linked-expense-"]').first(),
    ).toContainText("已入帳");

    // 2. Add shared group item ("自駕遊零食飲品", JPY 2000) and convert as group expense
    await page.getByTestId("add-shopping-item-btn").click();
    await page.locator("#shopping-title").fill("自駕遊零食飲品");
    await page.locator("#shopping-actual").fill("2000");
    await page.getByRole("button", { name: "加入購物清單" }).click();

    await expect(page.getByText("自駕遊零食飲品")).toBeVisible();
    await page
      .locator("article", { hasText: "自駕遊零食飲品" })
      .locator('[data-testid^="shopping-convert-btn-"]')
      .click();

    await expect(convertDialog).toBeVisible();
    await expect(
      convertDialog.getByTestId("convert-personal-toggle"),
    ).not.toBeChecked();
    await convertDialog.getByTestId("confirm-convert-btn").click();
    await expect(convertDialog).toBeHidden();

    // Reload and verify idempotent "已入帳" stamp persists with no duplicate convert button
    await page.reload();
    await page.getByTestId("shopping-scope-shared").click();
    const snackCard = page.locator("article", { hasText: "自駕遊零食飲品" });
    await expect(
      snackCard.locator('[data-testid^="shopping-linked-expense-"]'),
    ).toContainText("已入帳");
    await expect(
      snackCard.locator('[data-testid^="shopping-convert-btn-"]'),
    ).toHaveCount(0);

    // 3. 390px Mobile viewport responsiveness check before jumping to expenses
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const shoppingOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(shoppingOverflow).toBe(false);

    // Check create dialog on 390px
    await page.getByTestId("add-shopping-item-btn").click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const dialogOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(dialogOverflow).toBe(false);
    await page.getByRole("button", { name: "取消" }).click();

    // Click "已入帳" link to jump to /expenses and verify proxy item did NOT pollute group settlement
    await snackCard
      .locator('[data-testid^="shopping-linked-expense-"]')
      .click();
    await page.waitForURL((url) =>
      url.pathname.endsWith(`/trips/${tripId}/expenses`),
    );
    await expect(page.getByText("自駕遊零食飲品")).toBeVisible();
    await expect(page.getByText("幫阿妹買藥妝")).toBeVisible();
    // Group settlement only includes JPY 2,000 shared item -> Bob owes Alice JPY 1,000
    await expect(page.getByTestId("settlement-currency-JPY")).toContainText(
      "JPY 1,000",
    );
  });
});
