import { expect, test, type Page } from "@playwright/test";
import { createTripViaUi, signInViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

function attachErrorCollector(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (error) => {
    errors.push(`pageerror: ${error.message}`);
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      errors.push(`console.error: ${msg.text()}`);
    }
  });
  return errors;
}

const WHITE_COLOR_VALUES = new Set(["rgb(255, 255, 255)", "oklch(1 0 0)"]);
const SCANNER_INK_VALUES = new Set(["rgb(17, 17, 17)"]);

async function assertNoPureWhiteSurfacesInMain(
  page: Page,
  route: string,
): Promise<void> {
  const whiteHits = await page.evaluate(() => {
    const main = document.querySelector("main");
    if (!main) {
      return [];
    }

    const hits: string[] = [];
    const nodes = main.querySelectorAll<HTMLElement>("*");
    for (const el of nodes) {
      if (el.closest(".scanner-safe")) {
        continue;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        continue;
      }
      const bg = window.getComputedStyle(el).backgroundColor;
      if (bg === "rgb(255, 255, 255)" || bg === "oklch(1 0 0)") {
        hits.push(`${el.tagName.toLowerCase()}.${el.className} -> ${bg}`);
      }
    }
    return hits.slice(0, 5);
  });

  expect(
    whiteHits,
    `Unexpected pure white surfaces in dark mode on ${route}`,
  ).toEqual([]);
}

test.describe("Night Flight dark mode, scanner-safe surface & print fallback", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("switches light/dark/system persistently without hydration errors, enforces scanner-safe white cards, isolates share visitors, resets print to light, and fits 390px", async ({
    browser,
    page,
  }) => {
    const errors = attachErrorCollector(page);

    // 1. Landing page 3-state switching (light -> dark -> system) & reload persistence
    await page.goto("/");
    const switcher = page.getByTestId("theme-switcher").first();
    await expect(switcher).toBeVisible();

    await switcher.locator('[data-theme-option="light"]').click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme-preference",
      "light",
    );

    await switcher.locator('[data-theme-option="dark"]').click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme-preference",
      "dark",
    );

    // Verify cookie + localStorage sync
    const storageAndCookie = await page.evaluate(() => ({
      localStorageValue: window.localStorage.getItem("tabi:theme"),
      cookie: document.cookie,
    }));
    expect(storageAndCookie.localStorageValue).toBe("dark");
    expect(storageAndCookie.cookie).toContain("tabi_theme=dark");

    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme-preference",
      "dark",
    );

    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="system"]')
      .click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-theme-preference",
      "system",
    );
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);

    // Switch back to dark mode for authenticated trip workflow
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    const email = "night-flight@example.com";
    const password = "TravelerPass123!";
    await signUpViaUi(page, {
      name: "Night Traveler",
      email,
      password,
      visitHome: false,
    });

    const tripId = await createTripViaUi(page, {
      title: "紅眼航班東京行",
      destination: "Tokyo",
      startDate: "2026-06-01",
      endDate: "2026-06-03",
    });

    // Dark mode persists across trip navigation & reload
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.reload();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    // Add an itinerary item with localAddress to test LocalAddressDialog scanner-safe
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("新宿歌舞伎町飯店");
    await page.locator("#item-local-address").fill("東京都新宿区歌舞伎町1-1-1");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("新宿歌舞伎町飯店")).toBeVisible();

    await page.getByRole("button", { name: "出示當地地址" }).click();
    const localAddressSafe = page.getByTestId("local-address-scanner-safe");
    await expect(localAddressSafe).toBeVisible();
    const localAddressStyle = await localAddressSafe.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return { backgroundColor: cs.backgroundColor, color: cs.color };
    });
    expect(WHITE_COLOR_VALUES.has(localAddressStyle.backgroundColor)).toBe(true);
    expect(SCANNER_INK_VALUES.has(localAddressStyle.color)).toBe(true);
    await page.getByRole("button", { name: "關閉當地地址卡" }).click();
    await expect(localAddressSafe).toBeHidden();

    // 2. Scanner-Safe QR Ticket Card in dark mode
    await page.goto(`/trips/${tripId}/tickets`);
    await page.getByRole("button", { name: "新增票證" }).click();
    await page.locator("#ticket-title").fill("ANA NH860 登機證");
    await page.locator("#ticket-pnr").fill("NH860OK");
    await page.locator("#ticket-qr-payload").fill("M1TEST/NIGHT NH860OK");
    await page.getByRole("button", { name: "加入票證庫" }).click();
    await expect(page.getByText("ANA NH860 登機證")).toBeVisible();

    await page.getByRole("button", { name: "出示票證／QR" }).click();
    const ticketSafe = page.getByTestId("ticket-checkin-scanner-safe");
    await expect(ticketSafe).toBeVisible();
    await expect(page.getByTestId("ticket-qr-svg")).toBeVisible();

    const ticketSafeStyle = await ticketSafe.evaluate((el) => {
      const cs = window.getComputedStyle(el);
      return { backgroundColor: cs.backgroundColor, color: cs.color };
    });
    expect(WHITE_COLOR_VALUES.has(ticketSafeStyle.backgroundColor)).toBe(true);
    expect(SCANNER_INK_VALUES.has(ticketSafeStyle.color)).toBe(true);
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();
    await expect(ticketSafe).toBeHidden();

    // Verify all authenticated trip routes in dark mode have zero zebra white surfaces
    for (const darkRoute of [
      `/trips/${tripId}`,
      `/trips/${tripId}/today`,
      `/trips/${tripId}/expenses`,
      `/trips/${tripId}/tickets`,
      `/trips/${tripId}/settings`,
    ]) {
      await page.goto(darkRoute);
      await expect(page.locator("html")).toHaveClass(/\bdark\b/);
      await assertNoPureWhiteSurfacesInMain(page, darkRoute);
    }

    // 4. Print media override in dark mode forces light paper white background & dark ink text
    await page.goto(`/trips/${tripId}/print`);
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.emulateMedia({ media: "print" });
    const printStyles = await page.evaluate(() => {
      const cs = window.getComputedStyle(document.body);
      return { backgroundColor: cs.backgroundColor, color: cs.color };
    });
    expect(WHITE_COLOR_VALUES.has(printStyles.backgroundColor)).toBe(true);
    expect(printStyles.color).toBe("rgb(24, 23, 21)");
    await page.emulateMedia({ media: "screen" });

    // Enable public sharing for /share/[token] test
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "啟用唯讀公開分享" }).click();
    const previewLink = page.getByRole("link", { name: "開啟預覽" });
    await expect(previewLink).toBeVisible();
    const shareHref = await previewLink.getAttribute("href");
    if (!shareHref) {
      throw new Error("Expected public share URL");
    }

    // 3. Independent visitor on /share/[token] is unaffected by owner's dark preference
    const visitorContext = await browser.newContext();
    const visitorPage = await visitorContext.newPage();
    const visitorErrors = attachErrorCollector(visitorPage);

    await visitorPage.goto(shareHref);
    await expect(visitorPage.locator("html")).not.toHaveClass(/\bdark\b/);
    const visitorSwitcher = visitorPage.getByTestId("theme-switcher").first();
    await expect(visitorSwitcher).toBeVisible();

    await visitorSwitcher.locator('[data-theme-option="dark"]').click();
    await expect(visitorPage.locator("html")).toHaveClass(/\bdark\b/);
    await visitorPage.reload();
    await expect(visitorPage.locator("html")).toHaveClass(/\bdark\b/);

    await visitorPage
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="light"]')
      .click();
    await expect(visitorPage.locator("html")).not.toHaveClass(/\bdark\b/);
    expect(visitorErrors).toEqual([]);
    await visitorContext.close();

    // 5. 390px mobile viewport responsiveness check in dark mode
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const mobilePage = await mobileContext.newPage();
    const mobileErrors = attachErrorCollector(mobilePage);

    await mobilePage.goto("/");
    await mobilePage
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(mobilePage.locator("html")).toHaveClass(/\bdark\b/);
    expect(
      await mobilePage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);

    await signInViaUi(mobilePage, { email, password });

    const routesToCheck = [
      "/trips",
      `/trips/${tripId}`,
      `/trips/${tripId}/tickets`,
      shareHref,
    ];

    for (const route of routesToCheck) {
      await mobilePage.goto(route);
      await mobilePage.waitForLoadState("networkidle");
      await expect(mobilePage.getByTestId("theme-switcher").first()).toBeVisible();
      const fitsWidth = await mobilePage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      );
      expect(fitsWidth, `Route ${route} overflowed 390px width`).toBe(true);
    }

    expect(mobileErrors).toEqual([]);
    await mobileContext.close();

    expect(errors).toEqual([]);
  });
});
