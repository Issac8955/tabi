import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("M2 PR #5: 3-tier FX, advanced splits, per-currency settlements & budget dashboard", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("mocks Frankfurter FX, creates JPY tax+ratio split & HKD expense, records partial repayment, isolates personal expense, and checks 390px mobile + print view", async ({
    browser,
    page,
  }) => {
    // Strictly block any real Frankfurter calls & return deterministic mocked rates (1 JPY = 0.05 HKD)
    await page.route("https://api.frankfurter.dev/**", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          base: "HKD",
          date: "2026-12-09",
          rates: { JPY: 20, USD: 0.128 },
        }),
      });
    });

    await page.route("**/api/trips/*/fx-rates*", async (route) => {
      const res = await route.fetch();
      const json = (await res.json()) as {
        ok: boolean;
        data?: {
          baseCurrency: string;
          lockedRates: Record<string, number>;
        };
      };
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          data: {
            baseCurrency: json.data?.baseCurrency ?? "HKD",
            lockedRates: json.data?.lockedRates ?? {},
            liveRatesToBase: { JPY: 0.05, USD: 7.8125 },
            liveDate: "2026-12-09",
            liveUnavailable: false,
          },
        }),
      });
    });

    await signUpViaUi(page, {
      name: "Alice Owner",
      email: "alice-m2pr5@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京財務升級測試",
      destination: "Tokyo",
      startDate: "2026-12-09",
      endDate: "2026-12-11",
    });

    // Invite Bob as editor
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await signUpViaUi(bobPage, {
      name: "Bob Companion",
      email: "bob-m2pr5@example.com",
      password: "TravelerPass123!",
    });
    await bobPage.goto(inviteUrl);
    await bobPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bobPage.waitForURL((url) => url.pathname === `/trips/${tripId}`);
    await bobContext.close();

    // Navigate to expenses workspace
    await page.goto(`/trips/${tripId}/expenses`);
    await expect(page.getByTestId("budget-dashboard")).toBeVisible();

    // Set trip budget limit to HKD 1,000.00
    await page.getByTestId("trip-budget-limit-input").fill("1000");
    await page.getByTestId("save-budget-limit-btn").click();
    await expect(page.getByText("預算上限 HKD 1,000.00")).toBeVisible();

    // 1. Create JPY expense (3000 + 300 tax = 3300 JPY, ratio 2:1 -> Alice 2200, Bob 1100; FX falls back to mocked Frankfurter 0.05 -> HKD 165.00)
    await page.getByRole("button", { name: "新增支出" }).click();
    await page.locator("#expense-title").fill("居酒屋含稅聚餐");
    await page.locator("#expense-currency").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.locator("#expense-amount").fill("3000");
    await page.getByTestId("expense-tax-toggle").click();
    await page.locator("#expense-tax-minor").fill("300");

    await page.getByTestId("split-mode-ratio").click();
    const ratioInputs = page.locator('input[id^="ratio-weight-"]');
    await ratioInputs.nth(0).fill("2");
    await ratioInputs.nth(1).fill("1");

    await expect(page.getByTestId("split-preview")).toContainText("JPY 2,200");
    await expect(page.getByTestId("split-preview")).toContainText("JPY 1,100");

    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("居酒屋含稅聚餐")).toBeVisible();
    await expect(page.getByText("JPY 3,300", { exact: true })).toBeVisible();

    // 2. Create HKD expense (HKD 200.00 equal split -> 100.00 each, paid by Alice)
    await page.getByRole("button", { name: "新增支出" }).click();
    await page.locator("#expense-title").fill("機場快線車票");
    await page.locator("#expense-amount").fill("200");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("機場快線車票")).toBeVisible();

    // Verify separate JPY & HKD per-currency settlement panels + HKD 365.00 group total in dashboard
    const jpySection = page.getByTestId("settlement-currency-JPY");
    const hkdSection = page.getByTestId("settlement-currency-HKD");
    await expect(jpySection).toBeVisible();
    await expect(hkdSection).toBeVisible();
    await expect(jpySection).toContainText("JPY 1,100");
    await expect(hkdSection).toContainText("HKD 100.00");
    await expect(page.getByTestId("group-total-amount")).toContainText(
      "HKD 365.00",
    );

    // 3. Partial repayment: mark JPY 500 repaid -> remaining JPY 600
    await jpySection.getByRole("button", { name: "標記已還款" }).click();
    await page.locator("#settlement-amount").fill("500");
    await page.locator("#settlement-note").fill("現金先還 500");
    await page.getByRole("button", { name: "確認銷帳" }).click();

    await expect(jpySection).toContainText("JPY 600");
    await expect(page.getByTestId("settlements-history")).toContainText(
      "JPY 500",
    );
    await expect(page.getByTestId("settlements-history")).toContainText(
      "現金先還 500",
    );

    // 4. Create personal expense (HKD 500.00) -> increases myTotal but NOT groupTotal or settlements
    await page.getByRole("button", { name: "新增支出" }).click();
    await page.getByTestId("expense-personal-toggle").check();
    await page.locator("#expense-title").fill("個人私人禮物");
    await page.locator("#expense-amount").fill("500");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("個人私人禮物")).toBeVisible();
    await expect(page.getByTestId("group-total-amount")).toContainText(
      "HKD 365.00",
    );
    await expect(page.getByTestId("my-personal-portion")).toContainText(
      "HKD 500.00",
    );
    // My shared portion: (2200 * 0.05 = 110 HKD) + (100 HKD) = 210 HKD -> 210 + 500 = 710 HKD
    await expect(page.getByTestId("my-total-amount")).toContainText(
      "HKD 710.00",
    );

    // 5. 390px Mobile responsiveness check across workspace + expense dialog
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(200);
    const workspaceOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(workspaceOverflow).toBe(false);

    await page.getByRole("button", { name: "新增支出" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    const dialogOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(dialogOverflow).toBe(false);
    await page.getByRole("button", { name: "取消" }).click();

    // 6. Verify .scanner-safe printable settlement sheet hides personal expenses
    await page.getByTestId("print-settlement-link").click();
    await page.waitForURL((url) =>
      url.pathname.endsWith(`/trips/${tripId}/expenses/print`),
    );
    const printSheet = page.getByTestId("expenses-print-sheet");
    await expect(printSheet).toBeVisible();
    await expect(printSheet).toHaveClass(/\bscanner-safe\b/);
    await expect(printSheet).toContainText("居酒屋含稅聚餐");
    await expect(printSheet).not.toContainText("個人私人禮物");
  });
});
