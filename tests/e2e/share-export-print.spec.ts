import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("public template sharing, one-click clone, .ics export & print view", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("shares minimal public itinerary, clones template for another user, renders print view, and exports valid .ics", async ({
    browser,
    page,
  }) => {
    const ownerEmail = "share-owner@example.com";
    await signUpViaUi(page, {
      name: "Share Author",
      email: ownerEmail,
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "東京文化三日",
      destination: "Tokyo",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
    });

    // Add scheduled itinerary item
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("明治神宮參拜");
    await page.locator("#item-start-time").fill("09:30");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("明治神宮參拜")).toBeVisible();

    // Add private ticket that must never leak via public share
    await page.goto(`/trips/${tripId}/tickets`);
    await page.getByRole("button", { name: "新增票證" }).click();
    await page.getByRole("button", { name: "僅自己可見" }).click();
    await page.locator("#ticket-title").fill("機密保險單");
    await page.getByRole("button", { name: "加入票證庫" }).click();
    await expect(page.getByText("機密保險單")).toBeVisible();

    // Enable public sharing in settings
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "啟用唯讀公開分享" }).click();
    const previewLink = page.getByRole("link", { name: "開啟預覽" });
    await expect(previewLink).toBeVisible();
    const shareHref = await previewLink.getAttribute("href");
    if (!shareHref) {
      throw new Error("Expected public share URL");
    }

    // Anonymous guest visits /share/[token]: minimal disclosure verified
    const anonContext = await browser.newContext();
    const anonPage = await anonContext.newPage();
    await anonPage.goto(shareHref);
    await expect(anonPage.getByText("TABI · PUBLIC TEMPLATE")).toBeVisible();
    await expect(anonPage.getByText("東京文化三日")).toBeVisible();
    await expect(anonPage.getByText("明治神宮參拜")).toBeVisible();

    const anonBody = await anonPage.locator("body").innerText();
    expect(anonBody).not.toContain(ownerEmail);
    expect(anonBody).not.toContain("機密保險單");
    await anonContext.close();

    // User B signs up, visits /share/[token], and clones into own trip
    const contextB = await browser.newContext();
    const pageB = await contextB.newPage();
    await signUpViaUi(pageB, {
      name: "Template Cloner",
      email: "share-cloner@example.com",
      password: "TravelerPass123!",
    });
    await pageB.goto(shareHref);
    await pageB.locator("#clone-start-date").fill("2026-07-01");
    await pageB.locator("#clone-title").fill("我的複製東京行程");
    await pageB.getByRole("button", { name: "一鍵複製到我的旅程" }).click();

    await pageB.waitForURL(/\/trips\/[^/]+$/);
    expect(new URL(pageB.url()).pathname).not.toBe(`/trips/${tripId}`);
    await expect(pageB.getByText("我的複製東京行程")).toBeVisible();
    await expect(pageB.getByText("明治神宮參拜")).toBeVisible();
    await contextB.close();

    // Owner verifies print view & RFC 5545 .ics export
    await page.goto(`/trips/${tripId}/print`);
    await expect(page.getByText("東京文化三日")).toBeVisible();
    await expect(page.getByText("明治神宮參拜")).toBeVisible();

    const icsRes = await page.request.get(`/api/trips/${tripId}/export/ics`);
    expect(icsRes.status()).toBe(200);
    expect(icsRes.headers()["content-type"]).toContain("text/calendar");
    const icsText = await icsRes.text();
    expect(icsText).toContain("BEGIN:VCALENDAR");
    expect(icsText).toContain("END:VCALENDAR");
    expect(icsText).toContain("明治神宮參拜");
  });
});
