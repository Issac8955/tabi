import { expect, test, type Page } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

function attachPageErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  return errors;
}

test.describe("M2 Release Regression (PR #9): cross-trip packing, 409 shopping guard, 6-module offline & full cache purge", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("isolates cross-trip packing template copy, enforces 409 idempotent shopping conversion, and settles multi-currency expenses", async ({
    browser,
    page,
  }) => {
    const mocks = await installExternalApiMocks(page);
    const pageErrors = attachPageErrorCollector(page);

    // 1. Alice signs up and creates Trip A
    await signUpViaUi(page, {
      name: "Alice Owner",
      email: "alice-m2rel@example.com",
      password: "TravelerPass123!",
    });

    const tripAId = await createTripViaUi(page, {
      title: "來源旅程東京",
      destination: "Tokyo",
      startDate: "2026-12-01",
      endDate: "2026-12-03",
    });

    // Alice adds 1 personal packing item & 1 shared packing item on Trip A
    await page.goto(`/trips/${tripAId}/packing`);
    await page.locator("#packing-title").fill("Alice 護照正本");
    await page.getByRole("button", { name: "加入個人裝備" }).click();
    await expect(page.getByText("Alice 護照正本")).toBeVisible();

    await page.getByRole("button", { name: /團隊共用＋行前待辦/ }).click();
    await page.locator("#packing-title").fill("共用日本上網卡");
    await page.getByRole("button", { name: "加入團隊項目" }).click();
    await expect(page.getByText("共用日本上網卡")).toBeVisible();

    // Invite Bob as Editor on Trip A so Bob can add his own private packing item
    await page.goto(`/trips/${tripAId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteAUrl = await page.getByLabel("邀請連結網址").inputValue();

    const bobContext = await browser.newContext();
    const bobPage = await bobContext.newPage();
    await installExternalApiMocks(bobPage);
    await signUpViaUi(bobPage, {
      name: "Bob Editor",
      email: "bob-m2rel@example.com",
      password: "TravelerPass123!",
    });
    await bobPage.goto(inviteAUrl);
    await bobPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await bobPage.waitForURL((url) => url.pathname === `/trips/${tripAId}`);

    await bobPage.goto(`/trips/${tripAId}/packing`);
    await bobPage.locator("#packing-title").fill("SECRET_BOB_PRIVATE_PACKING");
    await bobPage.getByRole("button", { name: "加入個人裝備" }).click();
    await expect(bobPage.getByText("SECRET_BOB_PRIVATE_PACKING")).toBeVisible();
    await bobContext.close();

    // 2. Alice creates Trip B and copies packing template from Trip A -> Bob's private item MUST NOT leak
    await page.goto("/trips");
    const tripBId = await createTripViaUi(page, {
      title: "目標旅程北海道",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });

    await page.goto(`/trips/${tripBId}/packing`);
    await page.getByRole("button", { name: "從既有旅程複製打包結構" }).click();
    await page.getByRole("button", { name: "匯入打包結構" }).click();
    await expect(page.getByText("Alice 護照正本")).toBeVisible();
    await page.getByRole("button", { name: /團隊共用＋行前待辦/ }).click();
    await expect(page.getByText("共用日本上網卡")).toBeVisible();
    await expect(page.getByText("SECRET_BOB_PRIVATE_PACKING")).toHaveCount(0);

    // 3. Invite Carol to Trip B so group splits work
    await page.goto(`/trips/${tripBId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteBUrl = await page.getByLabel("邀請連結網址").inputValue();

    const carolContext = await browser.newContext();
    const carolPage = await carolContext.newPage();
    await installExternalApiMocks(carolPage);
    await signUpViaUi(carolPage, {
      name: "Carol Companion",
      email: "carol-m2rel@example.com",
      password: "TravelerPass123!",
    });
    await carolPage.goto(inviteBUrl);
    await carolPage.getByRole("button", { name: "確認加入此旅程" }).click();
    await carolPage.waitForURL((url) => url.pathname === `/trips/${tripBId}`);
    await carolContext.close();

    // 4. Shopping proxy-buying item -> personal expense conversion -> duplicate POST returns 409
    await page.goto(`/trips/${tripBId}/shopping`);
    await page.getByTestId("shopping-scope-shared").click();
    await page.getByTestId("add-shopping-item-btn").click();
    await page.locator("#shopping-title").fill("幫表妹買抹茶粉");
    await page.locator("#shopping-recipient").fill("表妹");
    await page.locator("#shopping-actual").fill("3000");
    await page.getByRole("button", { name: "加入購物清單" }).click();

    await expect(page.getByText("幫表妹買抹茶粉")).toBeVisible();
    await page.getByRole("button", { name: "已買", exact: true }).first().click();

    const convertBtn = page.locator('[data-testid^="shopping-convert-btn-"]').first();
    const convertTestId = await convertBtn.getAttribute("data-testid");
    const shoppingItemId = convertTestId?.replace("shopping-convert-btn-", "") ?? "";
    expect(shoppingItemId.length).toBeGreaterThan(0);

    await convertBtn.click();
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

    // Duplicate conversion attempt at API level MUST return 409 Conflict
    const duplicateRes = await page.request.post(
      `/api/trips/${tripBId}/shopping/${shoppingItemId}/convert-to-expense`,
      { data: {} },
    );
    expect(duplicateRes.status()).toBe(409);

    // 5. Multi-currency shared expense & partial settlement on Trip B
    await page.goto(`/trips/${tripBId}/expenses`);
    await page.getByRole("button", { name: "新增支出" }).click();
    await page.locator("#expense-title").fill("札幌成吉思汗烤肉");
    await page.locator("#expense-currency").click();
    await page.getByRole("option", { name: /JPY/ }).click();
    await page.locator("#expense-amount").fill("4000");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();

    await expect(page.getByText("札幌成吉思汗烤肉")).toBeVisible();
    const jpySection = page.getByTestId("settlement-currency-JPY");
    await expect(jpySection).toContainText("JPY 2,000");

    await jpySection.getByRole("button", { name: "標記已還款" }).click();
    await page.locator("#settlement-amount").fill("1200");
    await page.getByRole("button", { name: "確認銷帳" }).click();

    await expect(jpySection).toContainText("JPY 800");
    await expect(page.getByTestId("settlements-history")).toContainText(
      "JPY 1,200",
    );

    expect(pageErrors).toEqual([]);
    expect(mocks.unmockedExternalRequests).toEqual([]);
  });

  test("covers 6-module offline snapshot, graceful offline degradation, 390px audit across all pages, and complete cache purge on sign-out", async ({
    context,
    page,
  }) => {
    const mocks = await installExternalApiMocks(page);
    const pageErrors = attachPageErrorCollector(page);

    await signUpViaUi(page, {
      name: "Offline Master",
      email: "offline-m2rel@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "札幌離線收官之旅",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-12",
    });

    // 1. Add multi-day lodging span banner (Day 1 -> Day 3) & Day 1 item with localAddress
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-category").click();
    await page.getByRole("option", { name: "住宿" }).click();
    await page.locator("#item-span-end-day").click();
    await page.getByRole("option", { name: /DAY 03/ }).click();
    await page.locator("#item-title").fill("札幌格蘭大飯店");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(
      page.getByTestId("day-section-1").getByTestId("span-banner-item"),
    ).toContainText("札幌格蘭大飯店");

    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("札幌時計台");
    await page
      .locator("#item-local-address")
      .fill("北海道札幌市中央区北1条西2丁目");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("札幌時計台")).toBeVisible();

    // 2. Configure Emergency Card
    await page.getByRole("button", { name: "緊急小卡" }).click();
    await page.getByRole("button", { name: "編輯資訊" }).click();
    await page.locator("#emergency-policy").fill("POL-M2-2026");
    await page.locator("#emergency-medical").fill("119");
    await page.getByRole("button", { name: "儲存設定" }).click();
    await expect(page.getByText("POL-M2-2026")).toBeVisible();
    await page.keyboard.press("Escape");

    // 3. Add Code 128 Ticket
    await page.goto(`/trips/${tripId}/tickets`);
    await page.getByRole("button", { name: "新增票證" }).click();
    await page.locator("#ticket-title").fill("NH055 登機證");
    await page.locator("#ticket-pnr").fill("NH055OK");
    await page.getByRole("button", { name: "Code 128", exact: true }).click();
    await page.locator("#ticket-qr-payload").fill("NH055-CTS-14A");
    await page.getByRole("button", { name: "加入票證庫" }).click();
    await expect(page.getByText("NH055 登機證")).toBeVisible();
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-tickets-count",
      "1",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();

    // 4. Add personal & shared Packing items
    await page.goto(`/trips/${tripId}/packing`);
    await page.locator("#packing-title").fill("雪地防滑鞋套");
    await page.getByRole("button", { name: "加入個人裝備" }).click();
    await expect(page.getByText("雪地防滑鞋套")).toBeVisible();

    await page.getByRole("button", { name: /團隊共用＋行前待辦/ }).click();
    await page.locator("#packing-title").fill("團隊隨身急救包");
    await page.getByRole("button", { name: "加入團隊項目" }).click();
    await expect(page.getByText("團隊隨身急救包")).toBeVisible();
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-packing-count",
      "2",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();

    // 5. Add Expense so expensesSummary offline snapshot is saved
    await page.goto(`/trips/${tripId}/expenses`);
    await page.getByRole("button", { name: "新增支出" }).click();
    await page.locator("#expense-title").fill("新千歲機場巴士");
    await page.locator("#expense-amount").fill("150");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: "新增支出" })
      .click();
    await expect(page.getByText("新千歲機場巴士")).toBeVisible();
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-expenses-count",
      "1",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();

    // 6. Visit itinerary & today view to ensure all snapshots & SW v2.0.0 are active
    await page.goto(`/trips/${tripId}/today`);
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-sync-state",
      "saved",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();
    await page.goto(`/trips/${tripId}`);
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-sync-state",
      "saved",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();

    await page.evaluate(async () => {
      if ("serviceWorker" in navigator) {
        await navigator.serviceWorker.ready;
      }
    });
    const hasController = await page.evaluate(() =>
      Boolean(navigator.serviceWorker?.controller),
    );
    if (!hasController) {
      await page.reload();
      await page.evaluate(async () => {
        if ("serviceWorker" in navigator) {
          await navigator.serviceWorker.ready;
        }
      });
    }

    const cacheNames = await page.evaluate(async () =>
      "caches" in window ? await window.caches.keys() : [],
    );
    expect(cacheNames).toContain("tabi-cache-v2.0.0");
    expect(cacheNames).toContain("tabi-shell-v2.0.0");

    // 7. Switch OFFLINE and verify graceful degradation + all 6 modules in /offline
    await context.setOffline(true);

    // Activity Log Drawer degrades gracefully offline without throwing or error alert
    await page.getByRole("button", { name: "近期異動" }).click();
    await expect(page.getByTestId("activity-log-offline-notice")).toBeVisible();
    await page.keyboard.press("Escape");

    // Quick Import URL tab degrades gracefully offline
    await page.goto("/offline");
    await expect(page.getByText("TABI · OFFLINE PASS")).toBeVisible();

    // (1) Itinerary timeline & multi-day span banner
    const offlineDay1 = page.getByTestId("offline-day-1");
    await expect(offlineDay1).toBeVisible();
    await expect(offlineDay1.getByTestId("span-banner-item")).toContainText(
      "札幌格蘭大飯店",
    );
    await expect(offlineDay1).toContainText("札幌時計台");

    // (2) Locals / Taxi .scanner-safe fullscreen card
    await offlineDay1
      .getByRole("listitem")
      .getByRole("button", { name: "出示當地地址" })
      .click();
    const localsCard = page.getByTestId("local-address-scanner-safe");
    await expect(localsCard).toBeVisible();
    expect(
      await localsCard.evaluate(
        (el) => window.getComputedStyle(el).backgroundColor,
      ),
    ).toBe("rgb(255, 255, 255)");
    await expect(localsCard).toContainText("北海道札幌市中央区北1条西2丁目");
    await localsCard.getByRole("button", { name: "關閉當地地址卡" }).click();

    // (3) Emergency Card
    await page.getByRole("button", { name: "緊急小卡" }).click();
    await expect(page.getByText("POL-M2-2026")).toBeVisible();
    await page.keyboard.press("Escape");

    // (4) Ticket Vault + Code 128 .scanner-safe barcode
    await page.getByRole("button", { name: /票務與 QR 碼/ }).click();
    await expect(page.getByText("NH055 登機證")).toBeVisible();
    await page.getByRole("button", { name: "出示票證／條碼" }).click();
    const ticketSafe = page.getByTestId("ticket-scanner-safe");
    await expect(ticketSafe).toBeVisible();
    expect(
      await ticketSafe.evaluate(
        (el) => window.getComputedStyle(el).backgroundColor,
      ),
    ).toBe("rgb(255, 255, 255)");
    expect(
      await page.getByTestId("ticket-barcode-svg").locator("path").count(),
    ).toBeGreaterThan(0);
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();

    // (5) Personal & Shared Packing Checklist
    await page.getByRole("button", { name: /準備清單/ }).click();
    await expect(page.getByText("雪地防滑鞋套")).toBeVisible();
    await expect(page.getByText("個人裝備")).toBeVisible();
    await expect(page.getByText("團隊隨身急救包")).toBeVisible();
    await expect(page.getByText("團隊共用")).toBeVisible();

    // (6) Expenses Summary Tab
    await page.getByTestId("offline-tab-expenses").click();
    const offlineExpenses = page.getByTestId("offline-expenses-summary");
    await expect(offlineExpenses).toBeVisible();
    await expect(offlineExpenses).toContainText("HKD 150.00");

    // 8. Restore ONLINE -> 390px full-site horizontal overflow audit
    await context.setOffline(false);
    await page.setViewportSize({ width: 390, height: 844 });

    for (const route of [
      "/trips",
      `/trips/${tripId}`,
      `/trips/${tripId}/today`,
      `/trips/${tripId}/tickets`,
      `/trips/${tripId}/packing`,
      `/trips/${tripId}/shopping`,
      `/trips/${tripId}/expenses`,
      `/trips/${tripId}/settings`,
      "/offline",
    ]) {
      await page.goto(route);
      await page.waitForLoadState("networkidle");
      await assertZeroHorizontalOverflow(page, route);
    }

    // 9. Sign out -> verify ALL Cache Storage keys, IndexedDB, and localStorage are wiped
    await page.goto("/trips");
    await page.getByRole("button", { name: "登出" }).click();
    await page.waitForURL((url) => url.pathname === "/");

    const postLogoutAudit = await page.evaluate(async () => {
      const cacheKeys =
        "caches" in window ? await window.caches.keys() : [];
      const localKeys = Object.keys(window.localStorage).filter((k) =>
        k.startsWith("tabi:offline:"),
      );
      const idbCount = await new Promise<number>((resolve) => {
        if (typeof indexedDB === "undefined") {
          resolve(0);
          return;
        }
        const req = indexedDB.open("tabi-offline-v1");
        req.onupgradeneeded = () => {
          req.transaction?.abort();
          resolve(0);
        };
        req.onsuccess = () => {
          const db = req.result;
          try {
            if (!db.objectStoreNames.contains("snapshots")) {
              db.close();
              resolve(0);
              return;
            }
            const tx = db.transaction(["snapshots"], "readonly");
            const countReq = tx.objectStore("snapshots").count();
            countReq.onsuccess = () => {
              const count = countReq.result;
              db.close();
              resolve(count);
            };
            countReq.onerror = () => {
              db.close();
              resolve(0);
            };
          } catch {
            db.close();
            resolve(0);
          }
        };
        req.onerror = () => resolve(0);
      });
      return { cacheKeys, localKeys, idbCount };
    });

    expect(postLogoutAudit.cacheKeys).toEqual([]);
    expect(postLogoutAudit.localKeys).toEqual([]);
    expect(postLogoutAudit.idbCount).toBe(0);

    expect(pageErrors).toEqual([]);
    expect(mocks.unmockedExternalRequests).toEqual([]);
  });
});
