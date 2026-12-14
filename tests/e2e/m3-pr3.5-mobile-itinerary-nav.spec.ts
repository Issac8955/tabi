import { expect, test, type Page } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

function getZonedTodayIso(timeZone: string, offsetDays = 0): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = formatter.formatToParts(target);
  const map = new Map(parts.map((p) => [p.type, p.value]));
  return `${map.get("year")}-${map.get("month")}-${map.get("day")}`;
}

async function assertNoPureWhiteSurfacesInMain(
  page: Page,
  routeLabel: string,
): Promise<void> {
  await expect
    .poll(
      async () =>
        page.evaluate(() => {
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
        }),
      {
        message: `Unexpected pure white surfaces in dark mode on ${routeLabel}`,
        timeout: 2_000,
      },
    )
    .toEqual([]);
}

test.describe("M3 PR #3.5: Mobile Sticky Day Index, Dedicated Wishlist Switcher & All-Days Accordion", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("supports 390px sticky day index, URL persistence & degradation, 1-tap wishlist switch, accordion collapse, Cmd+K jump, 44px touch targets & Night Flight dark mode", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Mobile Nav Traveler",
      email: "m3-pr35-nav@example.com",
      password: "TravelerNav123!",
    });

    // Create an 8-day future trip (2027-03-01 .. 2027-03-08)
    const tripId = await createTripViaUi(page, {
      title: "沖繩八日跳島慢旅",
      destination: "Okinawa",
      startDate: "2027-03-01",
      endDate: "2027-03-08",
    });

    const daysRes = await page.request.get(`/api/trips/${tripId}/items`);
    expect(daysRes.status()).toBe(200);
    const daysJson = (await daysRes.json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const dayByNum = new Map(
      daysJson.data.days.map((d) => [d.dayNumber, d.id]),
    );

    // Seed Day 1 (4 stops including 1 time-locked)
    for (const item of [
      {
        title: "那霸空港取車",
        category: "transit",
        startTime: "09:30",
        isTimeLocked: true,
      },
      { title: "波上宮參拜", category: "attraction", startTime: "11:00" },
      { title: "第一牧志公設市場", category: "food", startTime: "12:30" },
      { title: "國際通散步採買", category: "shopping", startTime: "15:00" },
    ]) {
      const res = await page.request.post(`/api/trips/${tripId}/items`, {
        data: {
          tripDayId: dayByNum.get(1),
          status: "scheduled",
          ...item,
        },
      });
      expect(res.status()).toBe(201);
    }

    // Seed Day 2 (1 stop)
    const d2Res = await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        tripDayId: dayByNum.get(2),
        status: "scheduled",
        category: "attraction",
        title: "首里城公園",
      },
    });
    expect(d2Res.status()).toBe(201);

    // Seed Day 8 (1 stop)
    const d8Res = await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        tripDayId: dayByNum.get(8),
        status: "scheduled",
        category: "attraction",
        title: "沖繩美麗海水族館",
      },
    });
    expect(d8Res.status()).toBe(201);

    // Seed Wishlist (1 stop)
    const wishRes = await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        status: "wishlist",
        category: "food",
        title: "阿古豬涮涮鍋備案",
      },
    });
    expect(wishRes.status()).toBe(201);

    // Switch to 390x844 mobile viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${tripId}`);
    await expect(page.getByTestId("itinerary-sticky-nav")).toBeVisible();
    await expect(page.getByTestId("wishlist-count-badge")).toHaveText("1");

    // Wishlist must NOT render at the bottom of timeline on 390px mobile
    await expect(page.getByTestId("wishlist-panel")).toBeHidden();
    await assertZeroHorizontalOverflow(page, "390px timeline all-days");

    // Verify >= 44px touch target height on segmented tabs, day index chips, and collapse-all button
    for (const testId of [
      "view-tab-timeline",
      "view-tab-wishlist",
      "day-index-all",
      "day-index-day-1",
      "day-index-day-8",
      "toggle-all-days-collapse",
    ]) {
      const box = await page.getByTestId(testId).boundingBox();
      expect(box, `Missing boundingBox for ${testId}`).not.toBeNull();
      expect(box!.height, `${testId} height < 44px`).toBeGreaterThanOrEqual(44);
    }

    // 1 Tap Day 8 in sticky index bar -> Day 8 focused, URL ?day=8, reload preserves Day 8
    await page.getByTestId("day-index-day-8").click();
    await page.waitForURL((url) => url.searchParams.get("day") === "8");
    await expect(page.getByTestId("day-section-8")).toBeVisible();
    await expect(page.getByTestId("day-section-8")).toContainText(
      "沖繩美麗海水族館",
    );
    await expect(page.getByTestId("day-section-1")).toHaveCount(0);
    await assertZeroHorizontalOverflow(page, "390px focused day 8");

    await page.reload();
    await expect(page.getByTestId("day-section-8")).toBeVisible();
    await expect(page.getByTestId("day-section-8")).toContainText(
      "沖繩美麗海水族館",
    );
    await expect(page.getByTestId("day-section-1")).toHaveCount(0);

    // Invalid / out-of-bounds query params silently degrade to default All-Days view
    for (const invalidQuery of ["?day=999", "?day=abc"]) {
      await page.goto(`/trips/${tripId}${invalidQuery}`);
      await expect(page.getByTestId("day-section-1")).toBeVisible();
      await expect(page.getByTestId("day-section-8")).toBeVisible();
    }

    // 1 Tap [靈感池 · 1] -> immediately shows Wishlist without scrolling, reload preserves
    await page.getByTestId("view-tab-wishlist").click();
    await page.waitForURL((url) => url.searchParams.get("view") === "wishlist");
    await expect(page.getByTestId("wishlist-panel")).toBeVisible();
    await expect(page.getByTestId("wishlist-panel")).toContainText(
      "阿古豬涮涮鍋備案",
    );
    await expect(page.getByTestId("day-section-1")).toHaveCount(0);
    await assertZeroHorizontalOverflow(page, "390px dedicated wishlist");

    await page.reload();
    await expect(page.getByTestId("wishlist-panel")).toBeVisible();
    await expect(page.getByTestId("wishlist-panel")).toContainText(
      "阿古豬涮涮鍋備案",
    );

    // Switch back to Timeline -> All-Days
    await page.getByTestId("view-tab-timeline").click();
    await page.getByTestId("day-index-all").click();
    await expect(page.getByTestId("all-days-toolbar")).toBeVisible();

    // Collapse Day 1 -> inspect high-density summary card (Day 1 · 3/1 · 4 站 · … · 鎖定 1)
    await page.getByTestId("day-collapse-toggle-1").click();
    const collapsedDay1 = page.getByTestId("day-collapsed-summary-1");
    await expect(collapsedDay1).toBeVisible();
    await expect(collapsedDay1).toContainText("Day 1");
    await expect(collapsedDay1).toContainText("3/1");
    await expect(collapsedDay1).toContainText("4 站");
    await expect(collapsedDay1).toContainText("那霸空港取車、波上宮參拜、第一牧志公設市場…");
    await expect(collapsedDay1).toContainText("鎖定 1");

    // Toggle "全部收合" -> all 8 days collapsed -> "全部展開" -> all 8 expanded
    await page.getByTestId("toggle-all-days-collapse").click();
    await expect(page.getByTestId("toggle-all-days-collapse")).toContainText(
      "全部展開",
    );
    for (let d = 1; d <= 8; d += 1) {
      await expect(page.getByTestId(`day-collapsed-summary-${d}`)).toBeVisible();
    }

    await page.getByTestId("toggle-all-days-collapse").click();
    await expect(page.getByTestId("toggle-all-days-collapse")).toContainText(
      "全部收合",
    );
    for (let d = 1; d <= 8; d += 1) {
      await expect(page.getByTestId(`day-collapsed-summary-${d}`)).toHaveCount(
        0,
      );
    }

    // Cmd+K jump 1: From Wishlist, search Day 8 item -> switches to Day 8 and displays item
    await page.getByTestId("view-tab-wishlist").click();
    await page.waitForURL((url) => url.searchParams.get("view") === "wishlist");
    await page.getByTestId("trip-search-trigger").click();
    await expect(page.getByTestId("trip-search-dialog")).toBeVisible();
    await page.getByTestId("trip-search-input").fill("沖繩美麗海水族館");
    const resultFromWishlist = page
      .getByTestId("trip-search-result-item")
      .first();
    await expect(resultFromWishlist).toContainText("沖繩美麗海水族館");
    await resultFromWishlist.click();

    await page.waitForURL((url) => url.searchParams.get("day") === "8");
    await expect(page.getByTestId("day-section-8")).toBeVisible();
    await expect(page.getByTestId("day-section-8")).toContainText(
      "沖繩美麗海水族館",
    );

    // Cmd+K jump 2: In All-Days mode with all days collapsed, search Day 8 item -> expands Day 8
    await page.getByTestId("day-index-all").click();
    await page.getByTestId("toggle-all-days-collapse").click();
    await expect(page.getByTestId("day-collapsed-summary-8")).toBeVisible();

    await page.getByTestId("trip-search-trigger").click();
    await page.getByTestId("trip-search-input").fill("沖繩美麗海水族館");
    const resultFromCollapsed = page
      .getByTestId("trip-search-result-item")
      .first();
    await expect(resultFromCollapsed).toContainText("沖繩美麗海水族館");
    await resultFromCollapsed.click();

    await expect(page.getByTestId("day-collapsed-summary-8")).toHaveCount(0);
    await expect(page.getByTestId("day-section-8")).toContainText(
      "沖繩美麗海水族館",
    );

    // Cmd+K jump 3: From Day 2 focused mode, search Wishlist item -> switches to ?view=wishlist
    await page.getByTestId("day-index-day-2").click();
    await page.waitForURL((url) => url.searchParams.get("day") === "2");
    await page.getByTestId("trip-search-trigger").click();
    await page.getByTestId("trip-search-input").fill("阿古豬涮涮鍋備案");
    const resultToWishlist = page
      .getByTestId("trip-search-result-item")
      .first();
    await expect(resultToWishlist).toContainText("阿古豬涮涮鍋備案");
    await resultToWishlist.click();

    await page.waitForURL((url) => url.searchParams.get("view") === "wishlist");
    await expect(page.getByTestId("wishlist-panel")).toContainText(
      "阿古豬涮涮鍋備案",
    );

    // Night Flight dark mode check across Wishlist, D8, and All-Days at 390px
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await assertZeroHorizontalOverflow(page, "390px dark wishlist");
    await assertNoPureWhiteSurfacesInMain(page, "390px dark wishlist");

    await page.getByTestId("view-tab-timeline").click();
    await page.getByTestId("day-index-day-8").click();
    await assertZeroHorizontalOverflow(page, "390px dark day 8");
    await assertNoPureWhiteSurfacesInMain(page, "390px dark day 8");

    await page.getByTestId("day-index-all").click();
    await assertZeroHorizontalOverflow(page, "390px dark all-days");
    await assertNoPureWhiteSurfacesInMain(page, "390px dark all-days");

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });

  test("auto-focuses Today tab on ongoing trip, keeps desktop 2-column DnD layout, and preserves full print view", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Ongoing Traveler",
      email: "m3-pr35-ongoing@example.com",
      password: "TravelerNav123!",
    });

    const startTokyo = getZonedTodayIso("Asia/Tokyo", -2);
    const endTokyo = getZonedTodayIso("Asia/Tokyo", 2);

    const tripId = await createTripViaUi(page, {
      title: "東京五日進行中實測",
      destination: "Tokyo",
      startDate: startTokyo,
      endDate: endTokyo,
    });

    const daysRes = await page.request.get(`/api/trips/${tripId}/items`);
    const daysJson = (await daysRes.json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const dayByNum = new Map(
      daysJson.data.days.map((d) => [d.dayNumber, d.id]),
    );

    await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        tripDayId: dayByNum.get(1),
        status: "scheduled",
        category: "attraction",
        title: "第一天行程",
      },
    });
    await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        tripDayId: dayByNum.get(3),
        status: "scheduled",
        category: "attraction",
        title: "今日主線行程",
      },
    });
    await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        status: "wishlist",
        category: "food",
        title: "桌面側欄靈感項目",
      },
    });

    // 1. Mobile 390px without query params auto-focuses Day 3 ("今日")
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${tripId}`);

    const day3Chip = page.getByTestId("day-index-day-3");
    await expect(day3Chip).toBeVisible();
    await expect(day3Chip.getByTestId("day-index-today-badge")).toHaveText(
      "今日",
    );
    await expect(page.getByTestId("day-section-3")).toBeVisible();
    await expect(page.getByTestId("day-section-3")).toContainText(
      "今日主線行程",
    );
    await expect(page.getByTestId("day-section-1")).toHaveCount(0);
    await assertZeroHorizontalOverflow(page, "390px ongoing auto-today");

    // 2. Switching to All-Days persists ?day=all across reload
    await page.getByTestId("day-index-all").click();
    await page.waitForURL((url) => url.searchParams.get("day") === "all");
    await expect(page.getByTestId("day-section-1")).toBeVisible();
    await expect(page.getByTestId("day-section-3")).toBeVisible();

    await page.reload();
    await expect(page.getByTestId("day-section-1")).toBeVisible();
    await expect(page.getByTestId("day-section-3")).toBeVisible();

    // 3. Desktop 1280px keeps timeline + right Wishlist sidebar both visible
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(page.getByTestId("day-section-1")).toBeVisible();
    await expect(page.getByTestId("wishlist-panel")).toBeVisible();
    await expect(page.getByTestId("wishlist-panel")).toContainText(
      "桌面側欄靈感項目",
    );
    await assertZeroHorizontalOverflow(page, "1280px desktop all-days");

    // 4. Print view renders all 5 days regardless of single-day or collapsed state
    await page.goto(`/trips/${tripId}/print`);
    const printTimeline = page.getByTestId("print-section-timeline");
    await expect(printTimeline).toBeVisible();
    for (let d = 1; d <= 5; d += 1) {
      await expect(printTimeline).toContainText(
        `DAY ${String(d).padStart(2, "0")}`,
      );
    }

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });

  test("preserves window vertical scroll position when clicking sticky navigation tabs and day chips at 390px", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Scroll Guard Traveler",
      email: "m3-pr35-scroll@example.com",
      password: "TravelerNav123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "大阪滾動位置實測",
      destination: "Osaka",
      startDate: "2027-04-01",
      endDate: "2027-04-06",
    });

    const daysRes = await page.request.get(`/api/trips/${tripId}/items`);
    const daysJson = (await daysRes.json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const dayByNum = new Map(
      daysJson.data.days.map((d) => [d.dayNumber, d.id]),
    );

    for (let i = 1; i <= 6; i += 1) {
      await page.request.post(`/api/trips/${tripId}/items`, {
        data: {
          tripDayId: dayByNum.get(1),
          status: "scheduled",
          category: "attraction",
          title: `Day1 站點 ${i}`,
        },
      });
      await page.request.post(`/api/trips/${tripId}/items`, {
        data: {
          tripDayId: dayByNum.get(2),
          status: "scheduled",
          category: "food",
          title: `Day2 美食 ${i}`,
        },
      });
      await page.request.post(`/api/trips/${tripId}/items`, {
        data: {
          status: "wishlist",
          category: "shopping",
          title: `靈感備案 ${i}`,
        },
      });
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${tripId}?day=1`);
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("day-section-1")).toContainText("Day1 站點 6");

    // Scroll down past the Boarding Pass Header so the sticky nav sits pinned under TripTabsNav
    await page.evaluate(() => window.scrollTo(0, 420));
    await page.waitForTimeout(100);
    const scrollInfo = await page.evaluate(() => ({
      scrollY: window.scrollY,
      scrollHeight: document.documentElement.scrollHeight,
      clientHeight: document.documentElement.clientHeight,
    }));
    expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.clientHeight + 400);
    expect(scrollInfo.scrollY).toBeGreaterThanOrEqual(350);

    // Clicking D2 must NOT force scroll back to top
    await page.getByTestId("day-index-day-2").click();
    await page.waitForURL((url) => url.searchParams.get("day") === "2");
    await expect(page.getByTestId("day-section-2")).toContainText("Day2 美食 1");
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(
      350,
    );

    // Clicking D1 must NOT force scroll back to top
    await page.getByTestId("day-index-day-1").click();
    await page.waitForURL((url) => url.searchParams.get("day") === "1");
    await expect(page.getByTestId("day-section-1")).toContainText("Day1 站點 1");
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(
      350,
    );

    // Clicking 全覽 must NOT force scroll back to top
    await page.getByTestId("day-index-all").click();
    await page.waitForURL((url) => url.searchParams.get("day") === "all");
    await expect(page.getByTestId("all-days-toolbar")).toBeVisible();
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(
      350,
    );

    // Clicking [靈感池] and back to [行程時間軸] must NOT force scroll back to top
    await page.getByTestId("view-tab-wishlist").click();
    await page.waitForURL((url) => url.searchParams.get("view") === "wishlist");
    await expect(page.getByTestId("wishlist-panel")).toContainText("靈感備案 1");
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(
      350,
    );

    await page.getByTestId("view-tab-timeline").click();
    await page.waitForURL(
      (url) =>
        url.pathname === `/trips/${tripId}` && !url.searchParams.has("view"),
    );
    await expect(page.getByTestId("all-days-toolbar")).toBeVisible();
    await page.waitForTimeout(250);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(
      350,
    );

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
