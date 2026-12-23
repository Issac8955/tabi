import { expect, test } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("M3 PR #4.5: Point-to-Point Transit Assistant E2E", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("adds structured transit leg, checks buffer alert, opens .scanner-safe bilingual card, verifies live deep links (JP & KR), and applies atomic backup shift at 390px and desktop", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Transit E2E Traveler",
      email: "m3-pr45-transit@example.com",
      password: "TransitPass123!",
    });

    // 1. Japan Trip (Hokkaido)
    const jpTripId = await createTripViaUi(page, {
      title: "北海道轉乘實戰",
      destination: "Hokkaido",
      startDate: "2026-12-23",
      endDate: "2026-12-24",
    });

    const itinRes = await page.request.get(`/api/trips/${jpTripId}/items`);
    expect(itinRes.status()).toBe(200);
    const itinJson = (await itinRes.json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const day1Id = itinJson.data.days.find((d) => d.dayNumber === 1)!.id;

    // Seed 3 adjacent items on Day 1: A -> B (unlocked) -> C (locked)
    const resA = await page.request.post(`/api/trips/${jpTripId}/items`, {
      data: {
        tripDayId: day1Id,
        status: "scheduled",
        category: "attraction",
        title: "札幌車站",
        startTime: "08:00",
        endTime: "09:00",
        lat: 43.0686,
        lng: 141.3508,
      },
    });
    expect(resA.status()).toBe(201);
    const itemA = ((await resA.json()) as { data: { item: { id: string } } }).data.item;

    const resB = await page.request.post(`/api/trips/${jpTripId}/items`, {
      data: {
        tripDayId: day1Id,
        status: "scheduled",
        category: "attraction",
        title: "美瑛車站",
        startTime: "10:00",
        endTime: "11:00",
        isTimeLocked: false,
        lat: 43.5914,
        lng: 142.4673,
      },
    });
    expect(resB.status()).toBe(201);
    const itemB = ((await resB.json()) as { data: { item: { id: string } } }).data.item;

    const resC = await page.request.post(`/api/trips/${jpTripId}/items`, {
      data: {
        tripDayId: day1Id,
        status: "scheduled",
        category: "food",
        title: "預約湯咖哩",
        startTime: "11:15",
        endTime: "12:15",
        isTimeLocked: true,
      },
    });
    expect(resC.status()).toBe(201);
    const itemC = ((await resC.json()) as { data: { item: { id: string } } }).data.item;

    // Switch to 390px Mobile Viewport
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${jpTripId}?view=timeline&day=1`);
    await assertZeroHorizontalOverflow(page, "JP trip initial (390px)");

    const legCard = page.getByTestId(`transit-leg-card-${itemA.id}-${itemB.id}`);
    await expect(legCard).toBeVisible();

    // 2. Open Editor Dialog and save structured transit leg with local station names & backup next departure
    await legCard.getByTestId("transit-edit-leg-btn").click();
    const editorDialog = page.getByTestId("transit-leg-editor-dialog");
    await expect(editorDialog).toBeVisible();

    await editorDialog.locator("#transit-leg-line").fill("JR 函館本線（快速機場號）");
    await editorDialog.locator("#transit-leg-platform").fill("5號月台");
    await editorDialog.locator("#transit-leg-dep-station").fill("札幌站");
    await editorDialog.locator("#transit-leg-dep-local").fill("札幌駅");
    await editorDialog.locator("#transit-leg-arr-station").fill("美瑛站前");
    await editorDialog.locator("#transit-leg-arr-local").fill("美瑛駅前");
    await editorDialog.locator("#transit-leg-plan-dep").fill("09:00");
    await editorDialog.locator("#transit-leg-plan-arr").fill("09:50");
    await editorDialog.locator("#transit-leg-backup-dep").fill("10:00");
    await editorDialog.locator("#transit-leg-backup-arr").fill("10:50");
    await editorDialog.locator("#transit-leg-fare").fill("¥750 / IC卡可");
    await editorDialog.getByTestId("transit-leg-save-btn").click();
    await expect(editorDialog).toBeHidden();

    await expect(legCard).toContainText("JR 函館本線（快速機場號）");
    await expect(legCard).toContainText("5號月台");
    await expect(legCard).toContainText("備用下一班");

    // Transfer buffer alert: 09:00 + 50m = 09:50, next starts 10:00 -> 10m buffer (< 15m)
    await expect(legCard.getByTestId("transit-buffer-alert")).toBeVisible();
    await expect(legCard.getByTestId("transit-buffer-alert")).toContainText("緩衝不足");

    // 3. Dark Mode + .scanner-safe Bilingual Station Card & Boarding/Alighting toggle
    await page.evaluate(() => {
      document.documentElement.classList.add("dark");
    });
    await legCard.getByTestId("transit-station-card-btn").click();
    const stationCard = page.getByTestId("bilingual-station-card-dialog");
    await expect(stationCard).toBeVisible();

    const cardBg = await stationCard.evaluate(
      (el) => window.getComputedStyle(el).backgroundColor,
    );
    expect(cardBg).toBe("rgb(255, 255, 255)");

    // Default Alighting
    await expect(stationCard.getByTestId("station-card-local-name")).toHaveText(
      "美瑛駅前",
    );
    // Toggle Boarding
    await stationCard.getByTestId("station-mode-boarding").click();
    await expect(stationCard.getByTestId("station-card-local-name")).toHaveText(
      "札幌駅",
    );
    await stationCard.getByRole("button", { name: "關閉雙語站牌卡" }).click();
    await expect(stationCard).toBeHidden();
    await page.evaluate(() => {
      document.documentElement.classList.remove("dark");
    });

    // 4. Live Lookup Deep Links (Japan -> Google Maps Transit + Yahoo! Transit)
    await legCard.getByTestId("transit-live-lookup-btn").click();
    const googleHrefNow = await legCard
      .getByTestId("transit-link-google")
      .getAttribute("href");
    expect(googleHrefNow).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\//);
    expect(googleHrefNow).toContain("travelmode=transit");

    const yahooHref = await legCard
      .getByTestId("transit-link-yahoo")
      .getAttribute("href");
    expect(yahooHref).toMatch(/^https:\/\/transit\.yahoo\.co\.jp\/search\/result/);

    await legCard.getByTestId("lookup-departure-planned").click();
    const googleHrefPlanned = await legCard
      .getByTestId("transit-link-google")
      .getAttribute("href");
    expect(googleHrefPlanned).toContain("departure_time=");

    // 5. Click「改搭下一班」-> verify preview dialog (skipped locked + overlap warning) -> confirm apply
    await legCard.getByTestId("transit-apply-backup-btn").click();
    const backupDialog = page.getByTestId("apply-backup-transit-dialog");
    await expect(backupDialog).toBeVisible();
    await expect(
      backupDialog.getByTestId("backup-shift-skipped-locked-badge"),
    ).toBeVisible();
    await expect(
      backupDialog.getByTestId("backup-shift-overlap-warning"),
    ).toBeVisible();

    await backupDialog.getByTestId("backup-shift-confirm-btn").click();
    await expect(backupDialog).toBeHidden();

    // Leg updated & backup row cleared
    await expect(legCard).toContainText("10:00 → 10:50");
    await expect(legCard.getByTestId("transit-backup-row")).toHaveCount(0);

    // Timeline updated: itemB shifted to 11:00–12:00, locked itemC kept 11:15–12:15
    await expect(page.locator(`#item-${itemB.id}`)).toContainText("11:00");
    await expect(page.locator(`#item-${itemC.id}`)).toContainText("11:15");
    await assertZeroHorizontalOverflow(page, "JP trip after backup shift (390px)");

    // 6. Desktop 1280px sanity check
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(legCard).toBeVisible();

    // 7. South Korea Trip Deep Link check (Naver Map Web URL, never nmap://)
    await page.goto("/trips");
    const krTripId = await createTripViaUi(page, {
      title: "首爾轉乘驗證",
      destination: "Seoul",
      startDate: "2026-12-23",
      endDate: "2026-12-24",
    });
    const krItinJson = (await (
      await page.request.get(`/api/trips/${krTripId}/items`)
    ).json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const krDay1Id = krItinJson.data.days[0]!.id;

    const krA = (
      (await (
        await page.request.post(`/api/trips/${krTripId}/items`, {
          data: {
            tripDayId: krDay1Id,
            status: "scheduled",
            category: "attraction",
            title: "首爾站",
            localName: "서울역",
            lat: 37.5547,
            lng: 126.9707,
          },
        })
      ).json()) as { data: { item: { id: string } } }
    ).data.item;

    const krB = (
      (await (
        await page.request.post(`/api/trips/${krTripId}/items`, {
          data: {
            tripDayId: krDay1Id,
            status: "scheduled",
            category: "attraction",
            title: "明洞商圈",
            localName: "명동",
            lat: 37.5609,
            lng: 126.9863,
          },
        })
      ).json()) as { data: { item: { id: string } } }
    ).data.item;

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/trips/${krTripId}?view=timeline&day=1`);
    const krLegCard = page.getByTestId(`transit-leg-card-${krA.id}-${krB.id}`);
    await expect(krLegCard).toBeVisible();
    await krLegCard.getByTestId("transit-live-lookup-btn").click();
    const naverHref = await krLegCard
      .getByTestId("transit-link-naver")
      .getAttribute("href");
    expect(naverHref).toMatch(/^https:\/\/map\.naver\.com\/p\/directions\//);
    expect(naverHref).not.toContain("nmap://");
    await assertZeroHorizontalOverflow(page, "KR trip lookup (390px)");

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
