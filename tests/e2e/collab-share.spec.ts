import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("M2 PR #7: Optimistic locking (409), companion password share & activity log", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("triggers 409 optimistic lock conflict preserving draft and supports force overwrite, companion password share at 390px, and privacy-safe activity logs", async ({
    browser,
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

    // 1. Owner Alice signs up & creates a trip
    await signUpViaUi(page, {
      name: "Alice Owner",
      email: "alice-pr7@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京協作防衝突之旅",
      destination: "Tokyo",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });

    // Add initial itinerary item via UI
    await page.goto(`/trips/${tripId}`);
    await page.getByRole("button", { name: "新增行程項目" }).first().click();
    await page.locator("#item-title").fill("明治神宮早晨散步");
    await page.locator("#item-local-address").fill("東京都渋谷区代々木神園町1-1");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("明治神宮早晨散步")).toBeVisible();

    // Invite Editor Bob via Settings
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await signUpViaUi(bobPage, {
      name: "Bob Editor",
      email: "bob-pr7@example.com",
      password: "TravelerPass123!",
    });
    await bobPage.goto(inviteUrl);
    await bobPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bobPage.waitForURL((url) => url.pathname === `/trips/${tripId}`);

    // Bob adds a personal expense (must NEVER appear in activity logs!)
    await bobPage.goto(`/trips/${tripId}/expenses`);
    await bobPage.getByRole("button", { name: "新增支出" }).click();
    await bobPage.getByTestId("expense-personal-toggle").check();
    await bobPage.locator("#expense-title").fill("SECRET_BOB_PERSONAL_EXPENSE");
    await bobPage.locator("#expense-amount").fill("88");
    await bobPage.getByRole("dialog").getByRole("button", { name: "新增支出" }).click();
    await expect(bobPage.getByText("SECRET_BOB_PERSONAL_EXPENSE")).toBeVisible();

    // 2. Concurrent edit conflict (409) between Alice's tab and Bob's tab
    await page.goto(`/trips/${tripId}`);
    await bobPage.goto(`/trips/${tripId}`);

    // Both Alice and Bob open the edit dialog for the SAME item while it is at version 1
    await page
      .locator("article")
      .getByRole("button", { name: "編輯", exact: true })
      .first()
      .click();
    await bobPage
      .locator("article")
      .getByRole("button", { name: "編輯", exact: true })
      .first()
      .click();

    // Alice saves first -> advances version 1 -> 2
    await page.locator("#item-title").fill("明治神宮参拝（Alice 版）");
    await page.getByRole("button", { name: "儲存修改" }).click();
    await expect(page.getByText("明治神宮参拝（Alice 版）")).toBeVisible();

    // Bob tries saving stale version 1 with his draft -> sees 409 conflict banner & draft preserved
    await bobPage.locator("#item-title").fill("明治神宮早餐＋參拜（Bob 覆蓋版）");
    await bobPage.getByRole("button", { name: "儲存修改" }).click();

    const conflictBanner = bobPage.getByTestId("item-conflict-banner");
    await expect(conflictBanner).toBeVisible();
    await expect(conflictBanner).toContainText("明治神宮参拝（Alice 版）");
    await expect(bobPage.locator("#item-title")).toHaveValue(
      "明治神宮早餐＋參拜（Bob 覆蓋版）",
    );

    // Bob clicks "仍以我的修改覆蓋" -> saves successfully & persists after reload
    await bobPage.getByRole("button", { name: "仍以我的修改覆蓋" }).click();
    await expect(conflictBanner).toBeHidden();
    await bobPage.reload();
    await expect(
      bobPage.getByText("明治神宮早餐＋參拜（Bob 覆蓋版）"),
    ).toBeVisible();

    await bobContext.close();

    // 3. Verify Activity Log Drawer shows shared itinerary update & hides personal expense
    await page.reload();
    await page.getByRole("button", { name: "近期異動" }).click();
    const logRows = page.getByTestId("activity-log-row");
    await expect(logRows.first()).toBeVisible();
    await expect(page.getByRole("dialog")).toContainText(
      "明治神宮早餐＋參拜（Bob 覆蓋版）",
    );
    await expect(page.getByRole("dialog")).not.toContainText(
      "SECRET_BOB_PERSONAL_EXPENSE",
    );
    await page.keyboard.press("Escape");

    // 4. Alice configures password-protected Companion share on Settings
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "啟用唯讀公開分享" }).click();
    const shareUrlText = (
      await page.getByTestId("generated-share-url").textContent()
    )?.trim();
    expect(shareUrlText).toBeTruthy();

    // Switch default mode to companion & set access password (keep showSharedTickets unchecked)
    await page.locator("#share-default-mode").click();
    await page
      .getByRole("option", { name: /同行者大字精簡版/ })
      .click();
    await page.locator("#share-access-password").fill("tokyo2026");
    await page.getByRole("button", { name: "儲存分享設定" }).click();
    await expect(page.getByText("已啟用密碼保護")).toBeVisible();

    // 5. Incognito 390x844 mobile viewport visits share link
    const guestContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const guestPage = await guestContext.newPage();
    await guestPage.goto(shareUrlText!);

    await expect(
      guestPage.getByRole("heading", { name: "輸入通行密碼解鎖行程" }),
    ).toBeVisible();

    // Wrong password rejected
    await guestPage.locator("#share-unlock-password").fill("wrong-pass");
    await guestPage.getByRole("button", { name: "解鎖檢視行程" }).click();
    await expect(guestPage.getByText("通行密碼不正確")).toBeVisible();

    // Right password unlocks Companion mode & hides tickets
    await guestPage.locator("#share-unlock-password").fill("tokyo2026");
    await guestPage.getByRole("button", { name: "解鎖檢視行程" }).click();

    await expect(guestPage.getByTestId("companion-share-view")).toBeVisible();
    await expect(
      guestPage.getByText("此同行者分享模式預設隱藏所有團隊與個人票證憑證"),
    ).toBeVisible();

    // Open .scanner-safe local address card
    await guestPage
      .getByRole("button", { name: "問路／的士全屏卡" })
      .first()
      .click();
    await expect(guestPage.locator(".scanner-safe").first()).toBeVisible();
    await guestPage.keyboard.press("Escape");

    // Check 390px horizontal overflow
    const hasOverflow = await guestPage.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth,
    );
    expect(hasOverflow).toBe(false);

    await guestContext.close();
  });
});
