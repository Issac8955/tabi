import { expect, test } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("M3 PR #3: Cash Kitty, Personal FX Batches, Calculator, Split Presets & Analytics E2E", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("covers Cash Kitty settlement refund, isolated Personal FX Batches, FX/Tax calculator -> Expense + Split Preset, and SVG dashboard at 390px and desktop", async ({
    browser,
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Alice Custodian",
      email: "alice-m3pr3@example.com",
      password: "TravelerM3Pr3Pass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "北海道公數唱錢實戰",
      destination: "Sapporo",
      startDate: "2026-12-09",
      endDate: "2026-12-12",
    });

    // Set budget limit (HKD 2,000.00 = 200000 minor) for Burn Rate verification
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    // Invite Bob as editor in a separate context
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await installExternalApiMocks(bobPage);
    await signUpViaUi(bobPage, {
      name: "Bob Companion",
      email: "bob-m3pr3@example.com",
      password: "TravelerM3Pr3Pass123!",
    });
    await bobPage.goto(inviteUrl);
    await bobPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bobPage.waitForURL((url) => url.pathname === `/trips/${tripId}`);

    // Switch Alice to 390px mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${tripId}/expenses`);
    await expect(page.getByTestId("budget-dashboard")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "/expenses initial (390px)");

    // Set trip budget limit to HKD 2,000.00
    await page.getByTestId("trip-budget-limit-input").fill("2000");
    await page.getByTestId("save-budget-limit-btn").click();
    await expect(page.getByText("預算上限 HKD 2,000.00")).toBeVisible();

    // 1. Cash Kitty: create JPY kitty -> Alice contributes 10,000 -> Bob contributes 10,000 -> spend 12,000
    await page.getByTestId("kitty-create-btn").click();
    await page.getByTestId("kitty-name-input").fill("北海道日圓公數袋");
    await page.getByTestId("kitty-currency-select").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.getByTestId("kitty-create-submit").click();

    const kittyCard = page.locator('[data-testid^="cash-kitty-card-"]').first();
    await expect(kittyCard).toContainText("北海道日圓公數袋");

    // Alice contributes JPY 10,000
    await page.locator('[data-testid^="kitty-contribute-btn-"]').first().click();
    await page.getByTestId("kitty-contrib-amount-input").fill("10000");
    await page.getByTestId("kitty-contrib-submit").click();
    await expect(
      page.locator('[data-testid^="kitty-balance-"]').first(),
    ).toHaveText("JPY 10,000");

    // Bob contributes JPY 10,000
    await page.locator('[data-testid^="kitty-contribute-btn-"]').first().click();
    await page.getByTestId("kitty-contrib-member-select").click();
    await page.getByRole("option", { name: "Bob Companion" }).click();
    await page.getByTestId("kitty-contrib-amount-input").fill("10000");
    await page.getByTestId("kitty-contrib-submit").click();
    await expect(
      page.locator('[data-testid^="kitty-balance-"]').first(),
    ).toHaveText("JPY 20,000");

    // Spend JPY 12,000 equal split from kitty -> balance becomes JPY 8,000 and Alice refunds Bob JPY 4,000
    await page.locator('[data-testid^="kitty-spend-btn-"]').first().click();
    await page.locator("#expense-title").fill("札幌湯咖哩公數餐");
    await page.locator("#expense-amount").fill("12000");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("札幌湯咖哩公數餐")).toBeVisible();
    await expect(
      page.locator('[data-testid^="kitty-balance-"]').first(),
    ).toHaveText("JPY 8,000");

    const jpySettlement = page.getByTestId("settlement-currency-JPY");
    await expect(jpySettlement).toBeVisible();
    await expect(jpySettlement).toContainText("Alice Custodian");
    await expect(jpySettlement).toContainText("Bob Companion");
    await expect(jpySettlement).toContainText("JPY 4,000");
    await expect(jpySettlement).toContainText("-JPY 4,000");
    await expect(jpySettlement).toContainText("+JPY 4,000");

    // 2. Personal FX Batches: Alice adds 2 HKD->JPY batches (500->10000, 520->10000) => weighted rate 0.051
    await page.getByTestId("fx-batch-add-btn").click();
    await page.getByTestId("fx-batch-target-currency").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.getByTestId("fx-batch-base-amount").fill("500");
    await page.getByTestId("fx-batch-target-amount").fill("10000");
    await page.getByTestId("fx-batch-note").fill("中環百年找換店");
    await page.getByTestId("fx-batch-submit").click();
    await expect(page.getByText("中環百年找換店")).toBeVisible();

    await page.getByTestId("fx-batch-add-btn").click();
    await page.getByTestId("fx-batch-target-currency").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.getByTestId("fx-batch-base-amount").fill("520");
    await page.getByTestId("fx-batch-target-amount").fill("10000");
    await page.getByTestId("fx-batch-submit").click();

    await expect(page.getByTestId("fx-weighted-rate-JPY")).toContainText(
      "1 JPY = 0.051 HKD",
    );

    // Cross-user isolation check: Bob sees 0 of Alice's personal FX batches
    await bobPage.goto(`/trips/${tripId}/expenses`);
    await expect(bobPage.getByTestId("personal-fx-batches-panel")).toBeVisible();
    await expect(bobPage.getByTestId("fx-weighted-rate-JPY")).toHaveCount(0);
    await expect(bobPage.getByText("中環百年找換店")).toHaveCount(0);
    await bobContext.close();

    // 3. FX & Tax-Free Calculator -> Transfer to Expense + Create & Apply Split Preset -> Verify Dashboard
    await page.getByTestId("open-fx-calculator-btn").click();
    await expect(page.getByTestId("fx-tax-calculator-dialog")).toBeVisible();
    await page.getByTestId("calc-currency-select").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.getByTestId("calc-amount-input").fill("11000");
    await page.getByTestId("calc-title-input").fill("北海道藥妝免稅");
    await page.getByTestId("calc-preset-jp_10").click();
    await page.getByTestId("calc-rate-personal-btn").click();

    await expect(page.getByTestId("calc-result-foreign")).toHaveText(
      "JPY 10,000",
    );
    await expect(page.getByTestId("calc-result-base")).toHaveText(
      "HKD 510.00",
    );

    await page.getByTestId("calc-to-expense-btn").click();
    await expect(page.locator("#expense-title")).toHaveValue("北海道藥妝免稅");
    await expect(page.locator("#expense-amount")).toHaveValue("10000");

    // Save current equal split as a preset and apply it
    await page.getByTestId("save-split-preset-toggle").click();
    await page.getByTestId("split-preset-name-input").fill("雙人平均組");
    await page.getByTestId("split-preset-save-btn").click();
    const presetBtn = page.locator('[data-testid^="apply-split-preset-"]').first();
    await expect(presetBtn).toContainText("雙人平均組");
    await presetBtn.click();

    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("北海道藥妝免稅")).toBeVisible();
    await expect(page.getByTestId("daily-burn-rate-card")).toBeVisible();
    await expect(page.getByTestId("kitty-vs-regular-bar")).toBeVisible();
    await expect(page.getByTestId("group-category-analytics")).toBeVisible();
    await expect(page.getByTestId("group-daily-analytics")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "/expenses populated (390px)");

    // 4. Desktop + dark mode layout check
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
    });
    await assertZeroHorizontalOverflow(page, "/expenses dark (1280px)");

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
