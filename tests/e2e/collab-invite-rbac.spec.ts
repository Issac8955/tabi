import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("one-time anti-replay invitation links & RBAC downgrade", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("enforces single-use invite consumption and viewer downgrade UI restrictions", async ({
    browser,
    page,
  }) => {
    await signUpViaUi(page, {
      name: "Trip Host",
      email: "collab-host@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "北海道協作團",
      destination: "Sapporo",
    });

    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    // User B accepts one-time invite as editor
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    await signUpViaUi(pageB, {
      name: "User B",
      email: "collab-user-b@example.com",
      password: "TravelerPass123!",
    });
    await pageB.goto(inviteUrl);
    await pageB.getByRole("button", { name: "確認加入此旅程" }).click();
    await pageB.waitForURL((url) => url.pathname === `/trips/${tripId}`);
    await expect(
      pageB.getByRole("button", { name: "新增行程項目" }),
    ).toBeVisible();

    // User C attempts to replay the exact same invite link -> blocked
    const contextC = await browser.newContext();
    const pageC = await contextC.newPage();
    await signUpViaUi(pageC, {
      name: "User C",
      email: "collab-user-c@example.com",
      password: "TravelerPass123!",
    });
    await pageC.goto(inviteUrl);
    await expect(pageC.getByText("此邀請連結已被使用。")).toBeVisible();
    await expect(
      pageC.getByRole("button", { name: "確認加入此旅程" }),
    ).toHaveCount(0);
    await contextC.close();

    // Host downgrades User B to viewer on settings page
    await page.reload();
    await page.getByLabel("調整 User B 權限").click();
    await page.getByRole("option", { name: "檢視者" }).click();
    await expect(page.getByText("已更新成員權限")).toBeVisible();

    // User B reloads trip workspace and sees read-only mode (no mutation buttons)
    await pageB.reload();
    await expect(
      pageB.getByRole("button", { name: "新增行程項目" }),
    ).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: "新增靈感" })).toHaveCount(0);
    await expect(pageB.getByRole("button", { name: "加到此日" })).toHaveCount(0);
    await expect(pageB.getByText("檢視者", { exact: true }).first()).toBeVisible();

    await contextB.close();
  });
});
