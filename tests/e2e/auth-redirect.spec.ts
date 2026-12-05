import { expect, test } from "@playwright/test";
import { createTripViaUi, signInViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("auth, ?next= deep-link redirect, and open-redirect defense", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("renders clean boarding-pass entry and serves favicon/icon without 404", async ({
    page,
  }) => {
    await page.goto("/");

    await expect(page.getByText("HKG → Everywhere")).toBeVisible();
    await expect(page.getByText("Tabi 旅本")).toBeVisible();

    const bodyText = await page.locator("body").innerText();
    expect(bodyText).not.toMatch(/Phase\s*\d/i);
    expect(bodyText).not.toContain("/api/health");

    const faviconRes = await page.request.get("/favicon.ico");
    expect(faviconRes.status()).toBe(200);

    const iconRes = await page.request.get("/icon/192");
    expect(iconRes.status()).toBe(200);
  });

  test("preserves ?next= deep link after auth redirect and blocks //evil.com open redirect", async ({
    browser,
    page,
  }) => {
    const email = "redirect-owner@example.com";
    const password = "TravelerPass123!";

    await signUpViaUi(page, {
      name: "Redirect Owner",
      email,
      password,
    });
    const tripId = await createTripViaUi(page, {
      title: "大阪四日快閃",
      destination: "Osaka",
    });

    // Fresh unauthenticated context hits deep link directly
    const anonContext = await browser.newContext();
    const anonPage = await anonContext.newPage();

    await anonPage.goto(`/trips/${tripId}/tickets`);
    await anonPage.waitForURL((url) => url.pathname === "/");
    expect(new URL(anonPage.url()).searchParams.get("next")).toBe(
      `/trips/${tripId}/tickets`,
    );

    await signInViaUi(anonPage, { email, password });
    await anonPage.waitForURL(
      (url) => url.pathname === `/trips/${tripId}/tickets`,
    );
    await expect(anonPage.getByText("TABI · TICKET VAULT")).toBeVisible();
    await anonContext.close();

    // Open-redirect defense in another fresh context
    const evilContext = await browser.newContext();
    const evilPage = await evilContext.newPage();

    await evilPage.goto("/?next=//evil.com");
    await signInViaUi(evilPage, { email, password });
    await evilPage.waitForURL((url) => url.pathname === "/trips");
    expect(new URL(evilPage.url()).origin).toBe(new URL(page.url()).origin);
    expect(new URL(evilPage.url()).pathname).toBe("/trips");
    await evilContext.close();
  });
});
