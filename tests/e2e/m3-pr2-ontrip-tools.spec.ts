import { expect, test } from "@playwright/test";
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

async function seedTodayTripFixtures(page: import("@playwright/test").Page, tripId: string) {
  const itinRes = await page.request.get(`/api/trips/${tripId}/items`);
  expect(itinRes.status()).toBe(200);
  const itinJson = (await itinRes.json()) as {
    data: { days: Array<{ id: string; dayNumber: number }> };
  };
  const day1Id = itinJson.data.days.find((d) => d.dayNumber === 1)!.id;

  // 24h anchor item ensures NEXT UP + GPS distance renders reliably at any hour
  const anchorRes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      category: "transit",
      title: "東京車站集合點",
      startTime: "00:00",
      endTime: "23:59",
      isTimeLocked: true,
      locationName: "Tokyo Station",
      localName: "東京駅",
      localAddress: "東京都千代田区丸の内1-9-1",
      lat: 35.6812,
      lng: 139.7671,
    },
  });
  expect(anchorRes.status()).toBe(201);

  // First night lodging (for Immigration Card auto-extraction)
  const lodgingRes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      category: "lodging",
      title: "新宿格拉斯麗飯店",
      localName: "ホテルグレイスリー新宿",
      localAddress: "〒160-0022 東京都新宿区新宿3-1-1",
      localPhone: "03-1234-5678",
    },
  });
  expect(lodgingRes.status()).toBe(201);

  // Item A (unlocked, 10:00-11:00)
  const itemARes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      category: "attraction",
      title: "皇居東御苑",
      startTime: "10:00",
      endTime: "11:00",
      isTimeLocked: false,
      lat: 35.6852,
      lng: 139.7528,
    },
  });
  expect(itemARes.status()).toBe(201);
  const itemA = ((await itemARes.json()) as { data: { item: { id: string } } }).data.item;

  // Item B (time-locked, 11:15-12:00)
  const itemBRes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      category: "food",
      title: "築地壽司預約",
      startTime: "11:15",
      endTime: "12:00",
      isTimeLocked: true,
    },
  });
  expect(itemBRes.status()).toBe(201);
  const itemB = ((await itemBRes.json()) as { data: { item: { id: string } } }).data.item;

  // Item C (unlocked, 13:00-14:00)
  const itemCRes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      category: "attraction",
      title: "東京鐵塔",
      startTime: "13:00",
      endTime: "14:00",
      isTimeLocked: false,
    },
  });
  expect(itemCRes.status()).toBe(201);
  const itemC = ((await itemCRes.json()) as { data: { item: { id: string } } }).data.item;

  // Plan B items (Far Osaka vs Near Tokyo Station)
  const farPlanBRes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      isPlanB: true,
      category: "attraction",
      title: "大阪城公園備案",
      lat: 34.6873,
      lng: 135.5262,
    },
  });
  expect(farPlanBRes.status()).toBe(201);

  const nearPlanBRes = await page.request.post(`/api/trips/${tripId}/items`, {
    data: {
      tripDayId: day1Id,
      status: "scheduled",
      isPlanB: true,
      category: "food",
      title: "銀座地下街咖啡備案",
      lat: 35.6712,
      lng: 139.7649,
    },
  });
  expect(nearPlanBRes.status()).toBe(201);

  // Inbound flight ticket (for Immigration Card)
  const ticketRes = await page.request.post(`/api/trips/${tripId}/tickets`, {
    data: {
      ticketType: "flight",
      visibility: "shared",
      title: "去程班機 NH852",
      bookingReference: "E2EPNR88",
      eventDate: getZonedTodayIso("Asia/Tokyo", 0),
      eventTime: "08:30",
    },
  });
  expect(ticketRes.status()).toBe(201);

  return { itemA, itemB, itemC };
}

test.describe("M3 PR #2: On-Trip Ops Upgrade & Field Tools E2E", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("covers GPS distance, Plan B nearest sort, ARRIVED stamp, Ripple Shift, notes, .scanner-safe Immigration Card & sign-out anchor purge at 390px and desktop", async ({
    page,
    context,
  }) => {
    const mockHandle = await installExternalApiMocks(page);
    await context.grantPermissions([
      "geolocation",
      "clipboard-read",
      "clipboard-write",
    ]);
    await context.setGeolocation({ latitude: 35.6812, longitude: 139.7671 });
    await page.addInitScript(() => {
      const grantedGeolocation = {
        getCurrentPosition: (success: PositionCallback) => {
          success({
            coords: {
              latitude: 35.6812,
              longitude: 139.7671,
              accuracy: 15,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null,
              toJSON: () => ({}),
            },
            timestamp: Date.now(),
            toJSON: () => ({}),
          } as GeolocationPosition);
        },
        watchPosition: () => 0,
        clearWatch: () => undefined,
      };
      Object.defineProperty(navigator, "geolocation", {
        value: grantedGeolocation,
        configurable: true,
      });
    });

    await signUpViaUi(page, {
      name: "M3 Field Ops",
      email: "m3-pr2-ops@example.com",
      password: "FieldOpsPass123!",
    });

    const todayTokyo = getZonedTodayIso("Asia/Tokyo", 0);
    const endTokyo = getZonedTodayIso("Asia/Tokyo", 2);

    const tripId = await createTripViaUi(page, {
      title: "東京即戰實地測",
      destination: "Tokyo",
      startDate: todayTokyo,
      endDate: endTokyo,
    });

    const tzRes = await page.request.patch(`/api/trips/${tripId}`, {
      data: { timezone: "Asia/Tokyo" },
    });
    expect(tzRes.status()).toBe(200);

    const { itemA, itemB, itemC } = await seedTodayTripFixtures(page, tripId);

    // 1. Mobile 390px Today View verification
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${tripId}/today`);
    await expect(page.getByTestId("today-field-ops-bar")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "/today (390px)");

    // Next-Up GPS Distance badge renders
    await expect(page.getByTestId("next-up-distance")).toBeVisible();
    await expect(page.getByTestId("next-up-distance")).toContainText("直線距離");

    // 2. Plan B nearest sort
    const planBSortBtn = page.getByTestId("planb-sort-nearest-btn");
    await expect(planBSortBtn).toBeVisible();
    await planBSortBtn.click();
    const planBTexts = await page
      .locator("article")
      .filter({ hasText: "備案" })
      .allTextContents();
    expect(planBTexts[0]).toContain("銀座地下街咖啡備案");
    expect(planBTexts[1]).toContain("大阪城公園備案");
    await expect(page.getByTestId("planb-distance-badge").first()).toBeVisible();

    // 3. ARRIVED Stamp toggle on Item A
    await page.getByTestId(`toggle-arrived-${itemA.id}`).click();
    await expect(page.getByTestId(`arrived-stamp-${itemA.id}`)).toBeVisible();
    await expect(page.getByTestId(`arrived-stamp-${itemA.id}`)).toContainText(
      "ARRIVED",
    );

    // 4. Ripple Schedule Shift (+30m) skipping locked Item B
    await page.getByTestId("open-ripple-shift-btn").click();
    await expect(page.getByTestId("ripple-shift-dialog")).toBeVisible();
    await page.getByTestId("shift-preset-30").click();
    await expect(page.getByTestId("shift-skipped-locked-badge")).toBeVisible();
    await page.getByTestId("shift-apply-btn").click();

    await expect(page.getByTestId("ripple-shift-dialog")).toBeHidden();
    await expect(page.getByTestId(`today-item-time-${itemA.id}`)).toHaveText(
      "10:30",
    );
    await expect(page.getByTestId(`today-item-time-${itemB.id}`)).toHaveText(
      "11:15",
    );
    await expect(page.getByTestId(`today-item-time-${itemC.id}`)).toHaveText(
      "13:30",
    );

    // 5. Itinerary Notes (shared + private)
    await page.getByTestId(`item-notes-toggle-${itemA.id}`).click();
    await page.getByTestId(`note-vis-shared-${itemA.id}`).click();
    await page.getByTestId(`note-input-${itemA.id}`).fill("東口集合先買票");
    await page.getByTestId(`note-submit-${itemA.id}`).click();
    await expect(page.getByText("東口集合先買票")).toBeVisible();

    await page.getByTestId(`note-vis-private-${itemA.id}`).click();
    await page.getByTestId(`note-input-${itemA.id}`).fill("私人密碼筆記888");
    await page.getByTestId(`note-submit-${itemA.id}`).click();
    await expect(page.getByText("私人密碼筆記888")).toBeVisible();

    await assertZeroHorizontalOverflow(page, "/today after ops (390px)");

    // 6. Desktop 1280px + Dark Mode .scanner-safe Immigration Card + Temp Anchor + Sign-Out Purge
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
    });

    await page.getByTestId("open-immigration-card-btn").click();
    const immDialog = page.getByTestId("immigration-card-dialog");
    await expect(immDialog).toBeVisible();
    const bgColor = await immDialog.evaluate(
      (el) => window.getComputedStyle(el).backgroundColor,
    );
    expect(bgColor).toBe("rgb(255, 255, 255)");
    await expect(page.getByTestId("imm-postal-code-value")).toHaveText(
      "160-0022",
    );
    await expect(page.getByTestId("imm-inbound-flight-value")).toHaveText(
      "NH852",
    );

    await page.getByTestId("imm-hotel-name-copy").click();
    await expect(page.getByText("已複製住宿名稱")).toBeVisible();
    await page.getByRole("button", { name: "關閉入境卡" }).click();
    await expect(immDialog).toBeHidden();

    // 7. Create localStorage Temp Anchor and verify Sign Out clears it
    await page.getByTestId("temp-anchor-input").fill("新宿南口 B1 24號儲物櫃");
    await page.getByTestId("temp-anchor-save-btn").click();
    await expect(page.getByText("新宿南口 B1 24號儲物櫃")).toBeVisible();

    const storedKeysBeforeSignOut = await page.evaluate(() => {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith("tabi-temp-anchors-")) {
          keys.push(key);
        }
      }
      return keys;
    });
    expect(storedKeysBeforeSignOut.length).toBeGreaterThan(0);

    await page.goto("/trips");
    await page.getByRole("button", { name: "登出" }).click();
    await page.waitForURL((url) => url.pathname === "/");

    const storedKeysAfterSignOut = await page.evaluate(() => {
      const keys: string[] = [];
      for (let i = 0; i < window.localStorage.length; i += 1) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith("tabi-temp-anchors-")) {
          keys.push(key);
        }
      }
      return keys;
    });
    expect(storedKeysAfterSignOut).toEqual([]);

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });

  test("silently degrades when browser geolocation is denied at 390px without throwing red errors", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    const pageErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));

    await page.addInitScript(() => {
      const deniedGeolocation = {
        getCurrentPosition: (
          _success: PositionCallback,
          error?: PositionErrorCallback,
        ) => {
          if (error) {
            error({
              code: 1,
              message: "User denied Geolocation",
              PERMISSION_DENIED: 1,
              POSITION_UNAVAILABLE: 2,
              TIMEOUT: 3,
            } as GeolocationPositionError);
          }
        },
        watchPosition: () => 0,
        clearWatch: () => undefined,
      };
      Object.defineProperty(navigator, "geolocation", {
        value: deniedGeolocation,
        configurable: true,
      });
    });

    await signUpViaUi(page, {
      name: "No GPS Traveler",
      email: "m3-pr2-nogps@example.com",
      password: "NoGpsPassword123!",
    });

    const todayTokyo = getZonedTodayIso("Asia/Tokyo", 0);
    const endTokyo = getZonedTodayIso("Asia/Tokyo", 1);
    const tripId = await createTripViaUi(page, {
      title: "靜默降級測試",
      destination: "Tokyo",
      startDate: todayTokyo,
      endDate: endTokyo,
    });

    const tzRes = await page.request.patch(`/api/trips/${tripId}`, {
      data: { timezone: "Asia/Tokyo" },
    });
    expect(tzRes.status()).toBe(200);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${tripId}/today`);
    await expect(page.getByTestId("today-field-ops-bar")).toBeVisible();
    await expect(page.getByTestId("next-up-distance")).toHaveCount(0);
    await expect(page.getByTestId("planb-sort-nearest-btn")).toHaveCount(0);
    await expect(page.locator("[data-sonner-toast][data-type='error']")).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    await assertZeroHorizontalOverflow(page, "/today denied geolocation (390px)");

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
