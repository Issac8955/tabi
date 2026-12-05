import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("ticket vault shared/private isolation & fullscreen vector SVG QR card", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("isolates private tickets from collaborators and renders fullscreen SVG QR code", async ({
    browser,
    page,
  }) => {
    await signUpViaUi(page, {
      name: "Owner A",
      email: "ticket-owner-a@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京票證隔離測試",
      destination: "Tokyo",
    });

    // Generate invite link for User B
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    // User A creates one shared ticket and one private ticket
    await page.goto(`/trips/${tripId}/tickets`);

    await page.getByRole("button", { name: "新增票證" }).click();
    await page.locator("#ticket-title").fill("新幹線指定席");
    await page.locator("#ticket-pnr").fill("JR2026A");
    await page.locator("#ticket-qr-payload").fill("JR-SHARED-QR-2026");
    await page.getByRole("button", { name: "加入票證庫" }).click();
    await expect(page.getByText("新幹線指定席")).toBeVisible();

    await page.getByRole("button", { name: "新增票證" }).click();
    await page.getByRole("button", { name: "僅自己可見" }).click();
    await page.locator("#ticket-title").fill("個人旅遊保險");
    await page.locator("#ticket-pnr").fill("INS9999");
    await page.locator("#ticket-qr-payload").fill("PRIVATE-INS-QR-9999");
    await page.getByRole("button", { name: "加入票證庫" }).click();
    await expect(page.getByText("個人旅遊保險")).toBeVisible();

    // User A opens fullscreen vector QR code for private ticket
    const qrButtons = page.getByRole("button", { name: "出示票證／QR" });
    await qrButtons.first().click();

    const qrSvg = page.getByTestId("ticket-qr-svg");
    await expect(qrSvg).toBeVisible();
    expect(await qrSvg.locator("rect").count()).toBeGreaterThan(20);
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();
    await expect(qrSvg).toBeHidden();

    // User B joins in independent context and checks ticket visibility
    const bContext = await browser.newContext();
    const bPage = await bContext.newPage();
    await signUpViaUi(bPage, {
      name: "Companion B",
      email: "ticket-user-b@example.com",
      password: "TravelerPass123!",
    });
    await bPage.goto(inviteUrl);
    await bPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bPage.waitForURL((url) => url.pathname === `/trips/${tripId}`);

    await bPage.goto(`/trips/${tripId}/tickets`);
    await expect(bPage.getByText("新幹線指定席")).toBeVisible();
    await expect(bPage.getByText("JR2026A")).toBeVisible();

    // Strictly isolated: User B must NEVER see Owner A's private ticket
    await expect(bPage.getByText("個人旅遊保險")).toHaveCount(0);
    await expect(bPage.getByText("INS9999")).toHaveCount(0);

    // User B can still open shared ticket's fullscreen vector QR
    await bPage.getByRole("button", { name: "出示票證／QR" }).click();
    await expect(bPage.getByTestId("ticket-qr-svg")).toBeVisible();
    await bContext.close();
  });
});
