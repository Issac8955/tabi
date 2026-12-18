import { expect, test, type Page } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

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

test.describe("M3 PR #4: Comments, Polls, Task Assignment & Day Snapshots", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("executes wishlist poll -> promote to day, @mention comment XSS-safety, day snapshot save -> restore with Plan B protection, and task readiness at 390px + dark mode", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Owner Traveler",
      email: "m3-pr4-owner@example.com",
      password: "TravelerPr4Password123!",
    });

    await page.setViewportSize({ width: 390, height: 844 });

    const tripId = await createTripViaUi(page, {
      title: "京都深耕協作實測",
      destination: "Kyoto",
      startDate: "2026-10-10",
      endDate: "2026-10-12",
    });

    // Fetch days for deterministic Day 2 API fixture creation later
    const daysRes = await page.request.get(`/api/trips/${tripId}/items`);
    const daysJson = (await daysRes.json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const day2Id = daysJson.data.days.find((d) => d.dayNumber === 2)?.id;
    expect(day2Id).toBeTruthy();

    // 1. Switch to [靈感池] at 390px -> create poll -> vote -> promote winning option to Day 2
    await page.getByTestId("view-tab-wishlist").click();
    await page.waitForURL((url) => url.searchParams.get("view") === "wishlist");
    await expect(page.getByTestId("wishlist-polls-box")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "390px wishlist with polls box");

    await page.getByTestId("create-poll-btn").click();
    await expect(page.getByTestId("create-poll-dialog")).toBeVisible();
    await page.getByTestId("poll-question-input").fill("Day 2 午餐決策");
    await page.getByTestId("poll-option-input-0").fill("嵐山湯豆腐名店");
    await page.getByTestId("poll-option-input-1").fill("錦市場海鮮丼");
    await page.getByTestId("poll-submit-btn").click();

    const pollCard = page.locator('[data-testid^="poll-card-"]').first();
    await expect(pollCard).toContainText("Day 2 午餐決策");

    // Vote on option 1
    const firstOptionBtn = pollCard
      .locator('[data-testid^="poll-option-btn-"]')
      .first();
    await firstOptionBtn.click();
    await expect(firstOptionBtn).toContainText("1 票 (100%)");

    // Promote option 1 to DAY 02
    await pollCard.locator('[data-testid^="poll-promote-day-select-"]').click();
    await page.getByRole("option", { name: /DAY 02/ }).click();
    await pollCard.locator('[data-testid^="poll-promote-btn-"]').click();

    await page.waitForURL((url) => url.searchParams.get("day") === "2");
    await expect(page.getByTestId("day-section-2")).toContainText(
      "嵐山湯豆腐名店",
    );
    await assertZeroHorizontalOverflow(page, "390px Day 2 after poll promote");

    // 2. Open comment drawer on promoted item -> insert @mention + raw <script> tag -> verify safe plain-text rendering
    const day2Card = page
      .getByTestId("day-section-2")
      .getByTestId("itinerary-stub-card")
      .first();
    const commentsBtn = day2Card.locator('[data-testid^="item-comments-btn-"]');
    await commentsBtn.click();

    await expect(page.getByTestId("item-comments-dialog")).toBeVisible();
    await page.getByTestId("comment-mention-trigger").click();
    await expect(page.getByTestId("comment-mention-menu")).toBeVisible();
    await page
      .locator('[data-testid^="mention-member-"]')
      .filter({ hasText: "@Owner Traveler" })
      .first()
      .click();

    const existingDraft = await page
      .getByTestId("comment-content-input")
      .inputValue();
    await page
      .getByTestId("comment-content-input")
      .fill(`${existingDraft}<script>window.__xss=1</script> 請確認 11:30 訂位`);
    await page.getByTestId("comment-submit-btn").click();

    await expect(page.getByTestId("comment-mention-pill").first()).toHaveText(
      "@Owner Traveler",
    );
    await expect(page.getByTestId("item-comments-dialog")).toContainText(
      "<script>window.__xss=1</script> 請確認 11:30 訂位",
    );
    const xssEval = await page.evaluate(
      () => (window as unknown as { __xss?: unknown }).__xss,
    );
    expect(xssEval).toBeUndefined();

    // Close comments dialog with Escape
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("item-comments-dialog")).toHaveCount(0);
    await expect(commentsBtn).toContainText("留言 · 1");

    // 3. Save Day 2 snapshot -> add new Day 2 item -> restore snapshot -> verify new item preserved in Day 2 Plan B drawer
    await page.getByTestId("day-snapshots-btn-2").click();
    await expect(page.getByTestId("day-snapshots-dialog")).toBeVisible();
    await page.getByTestId("snapshot-label-input").fill("還原基準快照");
    await page.getByTestId("snapshot-save-btn").click();
    await expect(
      page.locator('[data-testid^="snapshot-card-"]').first(),
    ).toContainText("還原基準快照");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("day-snapshots-dialog")).toHaveCount(0);

    // Add a post-snapshot item on Day 2
    const addRes = await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        tripDayId: day2Id,
        status: "scheduled",
        category: "attraction",
        title: "快照後新增的嵐山竹林",
        startTime: "15:00",
      },
    });
    expect(addRes.status()).toBe(201);

    await page.reload();
    await expect(page.getByTestId("day-section-2")).toContainText(
      "快照後新增的嵐山竹林",
    );

    // Open snapshots -> verify diff warning -> restore (confirm 2-step click)
    await page.getByTestId("day-snapshots-btn-2").click();
    await expect(page.getByTestId("day-snapshots-dialog")).toBeVisible();
    const snapCard = page.locator('[data-testid^="snapshot-card-"]').first();
    await expect(snapCard).toContainText(
      "以下 1 個新項目將移至當日 Plan B 保留",
    );
    await expect(snapCard).toContainText("快照後新增的嵐山竹林");

    const restoreBtn = snapCard.locator(
      '[data-testid^="snapshot-restore-btn-"]',
    );
    await restoreBtn.click();
    await expect(restoreBtn).toContainText("確認還原此快照");
    await restoreBtn.click();

    await expect(page.getByTestId("day-snapshots-dialog")).toHaveCount(0);
    await expect(page.getByTestId("day-section-2")).toContainText(
      "嵐山湯豆腐名店",
    );
    await expect(page.getByTestId("plan-b-drawer-day-2")).toContainText(
      "快照後新增的嵐山竹林",
    );

    // 4. Go to Packing/Todo -> assign todo with dueDate -> check completion -> verify readiness banner & filter at 390px + dark mode
    await page.goto(`/trips/${tripId}/packing`);
    await expect(page.getByTestId("departure-readiness-banner")).toBeVisible();
    await page.getByRole("button", { name: /團隊共用＋行前待辦/ }).click();

    await page.locator("#packing-title").fill("購買 JR 關西廣域周遊券");
    await page.getByRole("button", { name: "標記為行前待辦" }).click();
    await page.getByTestId("packing-assignee-select").click();
    await page.getByRole("option", { name: /負責：Owner Traveler/ }).click();
    await page.getByTestId("packing-due-date-input").fill("2026-10-05");
    await page.getByRole("button", { name: "加入團隊項目" }).click();

    await expect(
      page.getByTestId("departure-readiness-percentage"),
    ).toContainText("0% Ready（0/1）");
    await expect(page.locator("main")).toContainText("購買 JR 關西廣域周遊券");
    await expect(page.locator("main")).toContainText("負責：Owner Traveler");
    await expect(page.locator("main")).toContainText("截止 2026-10-05");

    // Toggle「只看指派給我」filter
    await page.getByTestId("filter-assigned-to-me").click();
    await expect(page.locator("main")).toContainText("購買 JR 關西廣域周遊券");

    // Complete todo -> verify readiness updates to 100% Ready (1/1)
    await page
      .getByRole("button", { name: "勾選 購買 JR 關西廣域周遊券" })
      .click();
    await expect(
      page.getByTestId("departure-readiness-percentage"),
    ).toContainText("100% Ready（1/1）");

    await assertZeroHorizontalOverflow(page, "390px packing with readiness");

    // Night Flight dark mode check on Packing & Trip Itinerary at 390px
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await assertNoPureWhiteSurfacesInMain(page, "390px dark packing");

    await page.goto(`/trips/${tripId}?day=2`);
    await assertZeroHorizontalOverflow(page, "390px dark day 2");
    await assertNoPureWhiteSurfacesInMain(page, "390px dark day 2");

    // Desktop sanity check
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/trips/${tripId}?day=all`);
    await expect(page.getByTestId("wishlist-polls-box")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "1280px desktop all-days");

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
