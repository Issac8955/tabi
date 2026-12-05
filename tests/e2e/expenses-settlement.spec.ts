import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("multi-currency expenses & minimum-transfer settlement", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("records foreign currency expense split and persists minimum-transfer settlement", async ({
    browser,
    page,
  }) => {
    await signUpViaUi(page, {
      name: "Alice Owner",
      email: "alice-expense@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "京都分帳之旅",
      destination: "Kyoto",
    });

    // Create an invite link so Bob joins as collaborator
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrlInput = page.getByLabel("邀請連結網址");
    await expect(inviteUrlInput).toBeVisible();
    const inviteUrl = await inviteUrlInput.inputValue();

    // Bob joins via separate BrowserContext
    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await signUpViaUi(bobPage, {
      name: "Bob Companion",
      email: "bob-expense@example.com",
      password: "TravelerPass123!",
    });
    await bobPage.goto(inviteUrl);
    await bobPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bobPage.waitForURL((url) => url.pathname === `/trips/${tripId}`);
    await bobContext.close();

    // Alice opens expenses workspace and creates a JPY 6000 dinner split equally
    await page.goto(`/trips/${tripId}/expenses`);
    await page.getByRole("button", { name: "新增支出" }).click();

    await page.locator("#expense-title").fill("一蘭拉麵晚餐");
    await page.locator("#expense-currency").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.locator("#expense-amount").fill("6000");
    await page.locator("#expense-fx-rate").fill("0.05");

    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("一蘭拉麵晚餐")).toBeVisible();
    await expect(page.getByText("JPY 6,000", { exact: true })).toBeVisible();
    await expect(page.getByText("SETTLEMENT PLAN · HKD")).toBeVisible();

    // Both Alice and Bob are pre-selected equally: 6000 JPY * 0.05 = 300 HKD => Bob owes Alice HKD 150.00
    await expect(
      page.getByText("Bob Companion", { exact: true }).first(),
    ).toBeVisible();
    await expect(page.getByText("HKD 150.00").first()).toBeVisible();

    await page.reload();
    await expect(page.getByText("一蘭拉麵晚餐")).toBeVisible();
    await expect(page.getByText("HKD 150.00").first()).toBeVisible();
  });
});
