import { expect, test, type Page } from "@playwright/test";
import {
  createTripViaUi,
  mockOpenStreetMapTiles,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

const WHITE_COLOR_VALUES = new Set(["rgb(255, 255, 255)", "oklch(1 0 0)"]);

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

test.describe("M2 Itinerary Ops: Locals Card, Span Banners, Day Swap & Plan B", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("supports Night Flight .scanner-safe locals card + M1 fallback, span banner preservation during day swap, Plan B atomic swap, and 390px responsiveness", async ({
    page,
  }) => {
    await mockOpenStreetMapTiles(page);
    const errors = attachErrorCollector(page);

    // 1. Switch to Night Flight dark mode, sign up, and create a 3-day trip
    await page.goto("/");
    const switcher = page.getByTestId("theme-switcher").first();
    await switcher.locator('[data-theme-option="dark"]').click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);

    await signUpViaUi(page, {
      name: "M2 Traveler",
      email: "m2-ops-owner@example.com",
      password: "TravelerPass123!",
      visitHome: false,
    });

    await createTripViaUi(page, {
      title: "京都深秋五重奏",
      destination: "Kyoto",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
    });

    // 2a. Day 1 full M2 item with bookingStatus, localName, localPhone, localAddress -> test .scanner-safe card
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-booking-status").click();
    await page.getByRole("option", { name: "已預約" }).click();
    await page.locator("#item-title").fill("菊乃井本店懷石");
    await page.locator("#item-local-name").fill("菊乃井 本店");
    await page.locator("#item-local-phone").fill("+81 75-561-0015");
    await page
      .locator("#item-local-address")
      .fill("京都府京都市東山区下河原通八坂鳥居前下る下河原町459");
    await page.getByRole("button", { name: "加入行程" }).click();

    const day1Section = page.getByTestId("day-section-1");
    await expect(day1Section).toContainText("菊乃井本店懷石");
    await expect(day1Section.getByTestId("booking-status-booked")).toBeVisible();

    await day1Section
      .getByRole("button", { name: "出示當地地址" })
      .first()
      .click();
    const localsCard = page.getByTestId("local-address-scanner-safe");
    await expect(localsCard).toBeVisible();
    const cardBg = await localsCard.evaluate(
      (el) => window.getComputedStyle(el).backgroundColor,
    );
    expect(WHITE_COLOR_VALUES.has(cardBg)).toBe(true);
    await expect(localsCard).toContainText("菊乃井 本店");
    await expect(localsCard.getByTestId("locals-card-address")).toContainText(
      "京都府京都市東山区下河原通八坂鳥居前下る下河原町459",
    );
    await expect(
      localsCard.locator('a[href="tel:+8175-561-0015"]'),
    ).toBeVisible();
    await localsCard.getByRole("button", { name: "關閉當地地址卡" }).click();
    await expect(localsCard).toBeHidden();

    // 2b. Day 2 M1 legacy fallback item (no localName / localAddress / localPhone) -> fallback .scanner-safe card still opens cleanly
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-assignment").click();
    await page.getByRole("option", { name: /DAY 02/ }).click();
    await page.locator("#item-title").fill("嵐山渡月橋");
    await page.locator("#item-location-name").fill("Togetsukyo Bridge");
    await page.getByRole("button", { name: "加入行程" }).click();

    const day2Section = page.getByTestId("day-section-2");
    await expect(day2Section).toContainText("嵐山渡月橋");

    await day2Section
      .getByRole("button", { name: "出示當地地址" })
      .first()
      .click();
    await expect(localsCard).toBeVisible();
    const fallbackBg = await localsCard.evaluate(
      (el) => window.getComputedStyle(el).backgroundColor,
    );
    expect(WHITE_COLOR_VALUES.has(fallbackBg)).toBe(true);
    await expect(localsCard).toContainText("Togetsukyo Bridge");
    await localsCard.getByRole("button", { name: "關閉當地地址卡" }).click();
    await expect(localsCard).toBeHidden();

    // 3. Multi-day Day 1 -> Day 3 lodging span banner + Day 1 <-> Day 2 swap preserves span banner
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-category").click();
    await page.getByRole("option", { name: "住宿" }).click();
    await page.locator("#item-span-end-day").click();
    await page.getByRole("option", { name: /DAY 03/ }).click();
    await page.locator("#item-title").fill("京都麗思卡爾頓酒店");
    await page.getByRole("button", { name: "加入行程" }).click();

    const day3Section = page.getByTestId("day-section-3");
    await expect(day1Section.getByTestId("span-banner-item")).toContainText(
      "京都麗思卡爾頓酒店",
    );
    await expect(day1Section.getByTestId("span-banner-item")).toContainText(
      "入住",
    );
    await expect(day2Section.getByTestId("span-banner-item")).toContainText(
      "連住",
    );
    await expect(day3Section.getByTestId("span-banner-item")).toContainText(
      "退房",
    );

    // Trigger Day 1 <-> Day 2 swap
    await day1Section.getByRole("button", { name: "對調" }).click();
    await page.getByRole("button", { name: "確認整日對調" }).click();

    // Wait for swap results: single-day items swapped while Day 1-3 span remained intact
    await expect(
      day1Section.getByTestId("itinerary-stub-card").first(),
    ).toContainText("嵐山渡月橋");
    await expect(
      day2Section.getByTestId("itinerary-stub-card").first(),
    ).toContainText("菊乃井本店懷石");
    await expect(day1Section.getByTestId("span-banner-item")).toContainText(
      "入住",
    );
    await expect(day2Section.getByTestId("span-banner-item")).toContainText(
      "連住",
    );
    await expect(day3Section.getByTestId("span-banner-item")).toContainText(
      "退房",
    );

    // Reload to verify DB persistence
    await page.reload();
    await expect(
      page.getByTestId("day-section-1").getByTestId("itinerary-stub-card").first(),
    ).toContainText("嵐山渡月橋");
    await expect(
      page.getByTestId("day-section-2").getByTestId("itinerary-stub-card").first(),
    ).toContainText("菊乃井本店懷石");

    // 4. Plan B drawer add + atomic swap on Day 1
    const planBDrawerDay1 = page.getByTestId("plan-b-drawer-day-1");
    await planBDrawerDay1.getByRole("button", { name: "新增備案" }).click();
    await expect(page.locator("#item-is-plan-b")).toBeChecked();
    await page.locator("#item-title").fill("天龍寺雨備參拜");
    await page.getByRole("button", { name: "加入行程" }).click();

    await expect(planBDrawerDay1).toContainText("天龍寺雨備參拜");
    // Plan B must NOT appear in Day 1 main timeline cards yet
    await expect(
      page.getByTestId("day-section-1").getByTestId("itinerary-stub-card"),
    ).toHaveCount(1);

    // Atomic swap Plan B ("天龍寺雨備參拜") <-> Main ("嵐山渡月橋")
    await planBDrawerDay1.getByRole("button", { name: "與主行程互換" }).click();
    const swapDialog = page.getByRole("dialog", { name: "與當日主行程原子互換" });
    await expect(swapDialog).toBeVisible();
    await swapDialog.getByRole("button", { name: /嵐山渡月橋/ }).click();

    await expect(
      page.getByTestId("day-section-1").getByTestId("itinerary-stub-card").first(),
    ).toContainText("天龍寺雨備參拜");
    // Demoted main item is preserved in Plan B drawer, never deleted
    await expect(planBDrawerDay1).toContainText("嵐山渡月橋");

    // 5. 390px mobile dark-mode responsiveness & no unintended white surfaces
    await page.setViewportSize({ width: 390, height: 844 });
    const overflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(overflow).toBe(false);
    await assertNoPureWhiteSurfacesInMain(page, new URL(page.url()).pathname);

    expect(errors).toEqual([]);
  });
});
