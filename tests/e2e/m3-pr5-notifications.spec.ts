import { expect, test, type Page } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

const MOCK_PUSH_ENDPOINT = "https://push.example.test/sub-e2e-1";

// Syntactically valid 65-byte uncompressed P-256 test public keys (0x04 prefix + 64 bytes)
// generated at runtime so no static key-like literal appears in the repository.
const TEST_VAPID_PUBLIC_KEY = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.alloc(64, 0x11),
]).toString("base64url");

const TEST_MOCK_P256DH = Buffer.concat([
  Buffer.from([0x04]),
  Buffer.alloc(64, 0x22),
]).toString("base64url");

const TEST_MOCK_AUTH = Buffer.alloc(16, 0x33).toString("base64url");

async function assertBellToolbarAlignment(
  page: Page,
  options: {
    neighborTestId: string;
    expectedPx: number;
    requireSameRow?: boolean;
  },
): Promise<void> {
  const { neighborTestId, expectedPx, requireSameRow = false } = options;
  const bell = page.getByTestId("notification-bell-button");
  const neighbor = page.getByTestId(neighborTestId);
  await expect(bell).toBeVisible();
  await expect(neighbor).toBeVisible();

  // Measure both elements synchronously in the same animation frame so CSS entrance
  // transforms (e.g., `tabi-page-enter` translateY) cannot shift coordinates between reads.
  const metrics = await page.evaluate((targetNeighborTestId) => {
    const bellEl = document.querySelector(
      '[data-testid="notification-bell-button"]',
    );
    const neighborEl = document.querySelector(
      `[data-testid="${targetNeighborTestId}"]`,
    );
    if (!bellEl || !neighborEl) {
      return null;
    }

    const bellRect = bellEl.getBoundingClientRect();
    const neighborRect = neighborEl.getBoundingClientRect();
    const bellMidY = bellRect.top + bellRect.height / 2;
    const neighborMidY = neighborRect.top + neighborRect.height / 2;

    let sameRowDelta: number | null = null;
    const parent = bellEl.parentElement;
    if (parent) {
      for (const child of Array.from(parent.children)) {
        if (child === bellEl) {
          continue;
        }
        const rect = child.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) {
          continue;
        }
        const midY = rect.top + rect.height / 2;
        if (Math.abs(midY - bellMidY) < bellRect.height / 2) {
          const delta = Math.abs(midY - bellMidY);
          if (sameRowDelta === null || delta < sameRowDelta) {
            sameRowDelta = delta;
          }
        }
      }
    }

    return {
      bell: {
        width: bellRect.width,
        height: bellRect.height,
        centerY: bellMidY,
      },
      neighbor: {
        width: neighborRect.width,
        height: neighborRect.height,
        centerY: neighborMidY,
      },
      sameRowDelta,
    };
  }, neighborTestId);

  expect(
    metrics,
    `Expected DOM rects for notification-bell-button and ${neighborTestId}`,
  ).not.toBeNull();

  expect(
    Math.abs(metrics!.bell.height - expectedPx),
    `Expected notification-bell-button height ~${expectedPx}px, got ${metrics!.bell.height}`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(metrics!.bell.width - expectedPx),
    `Expected notification-bell-button width ~${expectedPx}px, got ${metrics!.bell.width}`,
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(metrics!.bell.height - metrics!.neighbor.height),
    `Expected notification-bell-button height (${metrics!.bell.height}px) to match ${neighborTestId} (${metrics!.neighbor.height}px)`,
  ).toBeLessThanOrEqual(1);

  const sameRowAsNeighbor =
    Math.abs(metrics!.bell.centerY - metrics!.neighbor.centerY) <
    metrics!.bell.height / 2;

  if (requireSameRow || sameRowAsNeighbor) {
    expect(
      Math.abs(metrics!.bell.centerY - metrics!.neighbor.centerY),
      `Expected notification-bell-button (centerY=${metrics!.bell.centerY}) to align vertically with ${neighborTestId} (centerY=${metrics!.neighbor.centerY})`,
    ).toBeLessThanOrEqual(1);
  } else {
    expect(
      metrics!.sameRowDelta,
      "Expected at least one visible sibling on the same toolbar row as notification-bell-button",
    ).not.toBeNull();
    expect(
      metrics!.sameRowDelta!,
      `Expected notification-bell-button to align vertically on its wrapped row (delta=${metrics!.sameRowDelta})`,
    ).toBeLessThanOrEqual(1);
  }
}

async function assertMobilePseudoTouchTarget(
  page: Page,
  testId: string,
  minPx = 44,
): Promise<void> {
  const locator = page.getByTestId(testId);
  await expect(locator).toBeVisible();
  const pseudo = await locator.evaluate((el) => {
    const style = window.getComputedStyle(el, "::after");
    return {
      content: style.content,
      display: style.display,
      width: Number.parseFloat(style.width),
      height: Number.parseFloat(style.height),
    };
  });
  expect(
    pseudo.content,
    `Expected ${testId}::after to have non-none content`,
  ).not.toBe("none");
  expect(
    pseudo.display,
    `Expected ${testId}::after to be rendered on mobile`,
  ).not.toBe("none");
  expect(
    pseudo.width,
    `Expected ${testId}::after width >= ${minPx}px, got ${pseudo.width}`,
  ).toBeGreaterThanOrEqual(minPx);
  expect(
    pseudo.height,
    `Expected ${testId}::after height >= ${minPx}px, got ${pseudo.height}`,
  ).toBeGreaterThanOrEqual(minPx);
}

async function assertUnreadBadgeNotClipped(page: Page): Promise<void> {
  const badge = page.getByTestId("notification-unread-badge");
  await expect(badge).toBeVisible();

  const box = await badge.boundingBox();
  expect(
    box,
    "Expected boundingBox for notification-unread-badge",
  ).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(16);
  expect(box!.height).toBeGreaterThanOrEqual(16);

  const viewport = page.viewportSize();
  if (viewport) {
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width + 0.5);
    expect(box!.y + box!.height).toBeLessThanOrEqual(viewport.height + 0.5);
  }

  const clippingAncestor = await badge.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    let parent = el.parentElement;
    while (parent) {
      const style = window.getComputedStyle(parent);
      const pRect = parent.getBoundingClientRect();
      if (
        /(hidden|clip|scroll|auto)/.test(style.overflowX) &&
        (rect.left < pRect.left - 0.5 || rect.right > pRect.right + 0.5)
      ) {
        return {
          axis: "x",
          tag: parent.tagName,
          className: parent.className,
          rect: { left: rect.left, right: rect.right },
          pRect: { left: pRect.left, right: pRect.right },
        };
      }
      if (
        /(hidden|clip|scroll|auto)/.test(style.overflowY) &&
        (rect.top < pRect.top - 0.5 || rect.bottom > pRect.bottom + 0.5)
      ) {
        return {
          axis: "y",
          tag: parent.tagName,
          className: parent.className,
          rect: { top: rect.top, bottom: rect.bottom },
          pRect: { top: pRect.top, bottom: pRect.bottom },
        };
      }
      parent = parent.parentElement;
    }
    return null;
  });

  expect(
    clippingAncestor,
    `Expected notification-unread-badge not to be clipped by any ancestor, clipped by: ${JSON.stringify(clippingAncestor)}`,
  ).toBeNull();
}

test.describe("M3 PR #5: Notification Center, Quiet Hours & Web Push Lifecycle", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("delivers sanitized collaborative notifications across members, tracks read state, and persists mark-all-read", async ({
    browser,
    page,
  }) => {
    const mockHost = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Host Alice",
      email: "m3-pr5-alice@example.com",
      password: "TravelerPr5Password123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "京都通知協作團",
      destination: "Kyoto",
      startDate: "2026-10-10",
      endDate: "2026-10-12",
    });

    // Add a scheduled itinerary item on Day 1 for commenting with @mention
    const daysRes = await page.request.get(`/api/trips/${tripId}/items`);
    expect(daysRes.status()).toBe(200);
    const daysBody = (await daysRes.json()) as {
      data: { days: Array<{ id: string; dayNumber: number }> };
    };
    const day1Id = daysBody.data.days.find((d) => d.dayNumber === 1)?.id;
    expect(day1Id).toBeTruthy();

    const createItemRes = await page.request.post(`/api/trips/${tripId}/items`, {
      data: {
        tripDayId: day1Id,
        status: "scheduled",
        category: "attraction",
        title: "清水寺晨訪",
        startTime: "08:30",
      },
    });
    expect(createItemRes.status()).toBe(201);

    // Host generates an editor invite link
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "產生邀請連結" }).click();
    const inviteUrl = await page.getByLabel("邀請連結網址").inputValue();

    // Member B signs up in an isolated browser context and accepts invite
    const contextB = await browser.newContext();
    const mockMemberB = await installExternalApiMocks(contextB);
    const pageB = await contextB.newPage();

    try {
      await signUpViaUi(pageB, {
        name: "Member Bob",
        email: "m3-pr5-bob@example.com",
        password: "TravelerPr5Password123!",
      });
      await pageB.goto(inviteUrl);
      await pageB.getByRole("button", { name: "確認加入此旅程" }).click();
      await pageB.waitForURL((url) => url.pathname === `/trips/${tripId}`);

      // Fetch member IDs to create a shared expense cleanly
      const membersRes = await page.request.get(`/api/trips/${tripId}/members`);
      expect(membersRes.status()).toBe(200);
      const membersBody = (await membersRes.json()) as {
        data: {
          members: Array<{ userId: string; userEmail: string; userName: string }>;
        };
      };
      const hostUserId = membersBody.data.members.find(
        (m) => m.userEmail === "m3-pr5-alice@example.com",
      )?.userId;
      const memberBUserId = membersBody.data.members.find(
        (m) => m.userEmail === "m3-pr5-bob@example.com",
      )?.userId;
      expect(hostUserId).toBeTruthy();
      expect(memberBUserId).toBeTruthy();

      // Member A creates a shared expense containing sensitive amount & private note
      const expenseRes = await page.request.post(
        `/api/trips/${tripId}/expenses`,
        {
          data: {
            title: "嵐山溫泉晚餐",
            category: "food",
            expenseDate: "2026-10-10",
            isPersonal: false,
            paidByUserId: hostUserId,
            currency: "JPY",
            amountMinor: 77777,
            splitMode: "equal",
            splits: [{ userId: hostUserId }, { userId: memberBUserId }],
            notes: "PRIVATE_EXPENSE_NOTE_999",
          },
        },
      );
      expect(expenseRes.status()).toBe(201);

      // Member A posts an itinerary comment mentioning @Member Bob via UI
      await page.goto(`/trips/${tripId}?day=1`);
      const day1Card = page
        .getByTestId("day-section-1")
        .getByTestId("itinerary-stub-card")
        .first();
      await day1Card.locator('[data-testid^="item-comments-btn-"]').click();
      await expect(page.getByTestId("item-comments-dialog")).toBeVisible();

      await page.getByTestId("comment-mention-trigger").click();
      await expect(page.getByTestId("comment-mention-menu")).toBeVisible();
      await page
        .locator('[data-testid^="mention-member-"]')
        .filter({ hasText: "@Member Bob" })
        .first()
        .click();

      const draft = await page
        .getByTestId("comment-content-input")
        .inputValue();
      await page
        .getByTestId("comment-content-input")
        .fill(`${draft}SECRET_COMMENT_TEXT_987`);
      await page.getByTestId("comment-submit-btn").click();
      await expect(page.getByTestId("comment-mention-pill").first()).toHaveText(
        "@Member Bob",
      );

      // Member B reloads trip page and inspects Notification Bell & Drawer
      await pageB.reload();
      await assertBellToolbarAlignment(pageB, {
        neighborTestId: "trip-search-trigger",
        expectedPx: 28,
        requireSameRow: true,
      });

      const badge = pageB.getByTestId("notification-unread-badge");
      await expect(badge).toBeVisible();
      await expect
        .poll(async () => Number((await badge.textContent())?.trim() ?? "0"))
        .toBeGreaterThanOrEqual(2);
      await assertUnreadBadgeNotClipped(pageB);
      const initialUnread = Number((await badge.textContent())?.trim() ?? "0");

      await pageB.getByTestId("notification-bell-button").click();
      const drawer = pageB.getByTestId("notification-drawer");
      await expect(drawer).toBeVisible();

      const items = drawer.getByTestId("notification-item");
      await expect
        .poll(async () => items.count())
        .toBeGreaterThanOrEqual(2);

      // Strict payload sanitization check: ZERO amount or raw comment/private note leakage
      const drawerText = (await drawer.textContent()) ?? "";
      expect(drawerText).not.toContain("77777");
      expect(drawerText).not.toContain("PRIVATE_EXPENSE_NOTE_999");
      expect(drawerText).not.toContain("SECRET_COMMENT_TEXT_987");

      // Click the shared-expense notification -> navigates to /expenses & decrements unread count by 1
      const expenseNotification = items.filter({ hasText: "支出" }).first();
      await expect(expenseNotification).toBeVisible();
      await expenseNotification.click();

      await pageB.waitForURL(
        (url) => url.pathname === `/trips/${tripId}/expenses`,
      );
      await expect(badge).toHaveText(String(initialUnread - 1));

      // Re-open drawer -> click Mark All Read -> badge disappears and persists across reload
      await pageB.getByTestId("notification-bell-button").click();
      await expect(drawer).toBeVisible();
      await pageB.getByTestId("mark-all-read-button").click();

      await expect(badge).toHaveCount(0);

      await pageB.reload();
      await expect(pageB.getByTestId("notification-bell-button")).toBeVisible();
      // Give the mount fetch time to settle and confirm badge stays absent
      await pageB.waitForLoadState("networkidle");
      await expect(badge).toHaveCount(0);

      expect(mockHost.unmockedExternalRequests).toEqual([]);
      expect(mockMemberB.unmockedExternalRequests).toEqual([]);
    } finally {
      await contextB.close();
    }
  });

  test("persists notification category toggles, quiet hours schedule, and timezone across reloads", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    await signUpViaUi(page, {
      name: "Prefs Traveler",
      email: "m3-pr5-prefs@example.com",
      password: "TravelerPr5Password123!",
    });

    await assertBellToolbarAlignment(page, {
      neighborTestId: "nav-templates-link",
      expectedPx: 32,
      requireSameRow: true,
    });

    await page.getByTestId("notification-bell-button").click();
    await expect(page.getByTestId("notification-drawer")).toBeVisible();
    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();

    // Toggle shared expenses notification OFF
    const expensesSwitch = page.getByTestId("pref-notify-expenses");
    await expect(expensesSwitch).toHaveAttribute("aria-checked", "true");
    await expensesSwitch.click();
    await expect(expensesSwitch).toHaveAttribute("aria-checked", "false");

    // Update quiet hours schedule & timezone and save
    await page.getByTestId("quiet-start-input").fill("22:30");
    await page.getByTestId("quiet-end-input").fill("06:30");
    await page.getByTestId("timezone-select").selectOption("Asia/Taipei");
    await page.getByTestId("pref-save-button").click();
    await expect(page.getByTestId("pref-save-status")).toBeVisible();

    // Reload page and confirm persistence from DB
    await page.reload();
    await page.getByTestId("notification-bell-button").click();
    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();

    await expect(page.getByTestId("quiet-start-input")).toHaveValue("22:30");
    await expect(page.getByTestId("quiet-end-input")).toHaveValue("06:30");
    await expect(page.getByTestId("timezone-select")).toHaveValue("Asia/Taipei");
    await expect(page.getByTestId("pref-notify-expenses")).toHaveAttribute(
      "aria-checked",
      "false",
    );

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });

  test("subscribes device via mocked PushManager and executes unified logout cleanup chain on sign-out", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    // Install deterministic browser Notification & PushManager mocks surviving page reloads via sessionStorage
    await page.addInitScript(
      ({ endpoint, p256dh, auth }) => {
        const SUB_FLAG_KEY = "__tabiMockPushSubscribed";
        const UNSUB_FLAG_KEY = "__tabiUnsubscribeCalled";

        let permissionState: NotificationPermission = "default";

        class MockNotification {
          static get permission(): NotificationPermission {
            return permissionState;
          }

          static async requestPermission(): Promise<NotificationPermission> {
            permissionState = "granted";
            return permissionState;
          }
        }

        Object.defineProperty(window, "Notification", {
          configurable: true,
          writable: true,
          value: MockNotification,
        });

        if (!("PushManager" in window)) {
          Object.defineProperty(window, "PushManager", {
            configurable: true,
            writable: true,
            value: function MockPushManager() {},
          });
        }

        const createMockSubscription = () => ({
          endpoint,
          expirationTime: null,
          options: { userVisibleOnly: true, applicationServerKey: null },
          getKey: () => null,
          toJSON: () => ({
            endpoint,
            keys: { p256dh, auth },
          }),
          unsubscribe: async () => {
            (
              window as unknown as { __tabiUnsubscribeCalled?: boolean }
            ).__tabiUnsubscribeCalled = true;
            window.sessionStorage.setItem(UNSUB_FLAG_KEY, "true");
            window.sessionStorage.removeItem(SUB_FLAG_KEY);
            return true;
          },
        });

        const mockRegistration = {
          scope: "/",
          pushManager: {
            getSubscription: async () =>
              window.sessionStorage.getItem(SUB_FLAG_KEY) === "true"
                ? createMockSubscription()
                : null,
            subscribe: async () => {
              window.sessionStorage.setItem(SUB_FLAG_KEY, "true");
              return createMockSubscription();
            },
          },
          unregister: async () => true,
        };

        const mockSwContainer = {
          controller: null,
          ready: Promise.resolve(mockRegistration),
          getRegistration: async () => mockRegistration,
          getRegistrations: async () => [mockRegistration],
          register: async () => mockRegistration,
          addEventListener: () => {},
          removeEventListener: () => {},
        };

        Object.defineProperty(navigator, "serviceWorker", {
          configurable: true,
          value: mockSwContainer,
        });
      },
      {
        endpoint: MOCK_PUSH_ENDPOINT,
        p256dh: TEST_MOCK_P256DH,
        auth: TEST_MOCK_AUTH,
      },
    );

    // Pass through real backend preferences API while advertising a test VAPID public key
    await page.route("**/api/notifications/preferences", async (route) => {
      const response = await route.fetch();
      const rawText = await response.text();
      try {
        const parsed = JSON.parse(rawText) as {
          ok?: boolean;
          data?: Record<string, unknown>;
        };
        if (parsed.ok && parsed.data) {
          parsed.data.pushConfigured = true;
          parsed.data.vapidPublicKey = TEST_VAPID_PUBLIC_KEY;
        }
        await route.fulfill({
          status: response.status(),
          headers: response.headers(),
          contentType: "application/json",
          body: JSON.stringify(parsed),
        });
      } catch {
        await route.fulfill({
          status: response.status(),
          headers: response.headers(),
          body: rawText,
        });
      }
    });

    const pushPostCalls: Array<{ status: number; endpoint?: string }> = [];
    const pushDeleteCalls: Array<{ status: number; endpoint?: string }> = [];

    page.on("response", (res) => {
      const url = new URL(res.url());
      if (url.pathname !== "/api/push/subscriptions") {
        return;
      }
      const req = res.request();
      let endpoint: string | undefined;
      try {
        const parsed = req.postDataJSON() as { endpoint?: string } | null;
        endpoint = parsed?.endpoint;
      } catch {
        endpoint = undefined;
      }
      if (req.method() === "POST") {
        pushPostCalls.push({ status: res.status(), endpoint });
      } else if (req.method() === "DELETE") {
        pushDeleteCalls.push({ status: res.status(), endpoint });
      }
    });

    await signUpViaUi(page, {
      name: "Push Traveler",
      email: "m3-pr5-push@example.com",
      password: "TravelerPr5Password123!",
    });

    // Open notification settings on /trips and toggle Web Push ON
    await page.getByTestId("notification-bell-button").click();
    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();

    const pushToggle = page.getByTestId("push-toggle");
    await expect(pushToggle).toBeEnabled();
    await expect(pushToggle).toHaveAttribute("aria-checked", "false");

    await pushToggle.click();

    await expect
      .poll(() => pushPostCalls.length)
      .toBeGreaterThanOrEqual(1);
    expect(pushPostCalls[0]).toEqual({
      status: 201,
      endpoint: MOCK_PUSH_ENDPOINT,
    });
    await expect(pushToggle).toHaveAttribute("aria-checked", "true");

    // Close drawer and sign out from /trips -> verify unified logout cleanup chain
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("notification-drawer")).toHaveCount(0);

    await page.getByRole("button", { name: "登出" }).click();
    await page.waitForURL((url) => url.pathname === "/", { timeout: 15_000 });

    await expect
      .poll(() => pushDeleteCalls.length)
      .toBeGreaterThanOrEqual(1);
    expect(pushDeleteCalls[0]).toEqual({
      status: 200,
      endpoint: MOCK_PUSH_ENDPOINT,
    });

    const unsubscribeCalled = await page.evaluate(() =>
      window.sessionStorage.getItem("__tabiUnsubscribeCalled"),
    );
    expect(unsubscribeCalled).toBe("true");

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });

  test("aligns notification bell with toolbar buttons, preserves >=44px mobile touch area, prevents badge clipping, and maintains zero horizontal overflow at 390px in both light and dark themes", async ({
    page,
  }) => {
    const mockHandle = await installExternalApiMocks(page);

    // Augment unreadCount when empty so the unread badge is rendered and checked for clipping on 390px viewports
    await page.route("**/api/notifications?*", async (route) => {
      if (route.request().method() !== "GET") {
        await route.continue();
        return;
      }
      const response = await route.fetch();
      const rawText = await response.text();
      try {
        const parsed = JSON.parse(rawText) as {
          ok?: boolean;
          data?: { unreadCount?: number; [key: string]: unknown };
        };
        if (parsed.ok && parsed.data && (parsed.data.unreadCount ?? 0) === 0) {
          parsed.data.unreadCount = 3;
        }
        await route.fulfill({
          status: response.status(),
          headers: response.headers(),
          contentType: "application/json",
          body: JSON.stringify(parsed),
        });
      } catch {
        await route.fulfill({
          status: response.status(),
          headers: response.headers(),
          body: rawText,
        });
      }
    });

    await page.setViewportSize({ width: 390, height: 844 });

    await signUpViaUi(page, {
      name: "Mobile Traveler",
      email: "m3-pr5-mobile@example.com",
      password: "TravelerPr5Password123!",
    });

    // 1. /trips in Light theme
    await assertBellToolbarAlignment(page, {
      neighborTestId: "nav-templates-link",
      expectedPx: 32,
    });
    await assertMobilePseudoTouchTarget(page, "notification-bell-button", 44);
    await assertUnreadBadgeNotClipped(page);
    await assertZeroHorizontalOverflow(page, "390px /trips light");

    await page.getByTestId("notification-bell-button").click();
    await expect(page.getByTestId("notification-drawer")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "390px /trips drawer list light");

    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();
    await assertZeroHorizontalOverflow(
      page,
      "390px /trips drawer settings light",
    );

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("notification-drawer")).toHaveCount(0);

    // 2. /trips in Dark theme (Night Flight)
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await assertBellToolbarAlignment(page, {
      neighborTestId: "nav-templates-link",
      expectedPx: 32,
    });
    await assertMobilePseudoTouchTarget(page, "notification-bell-button", 44);
    await assertUnreadBadgeNotClipped(page);
    await assertZeroHorizontalOverflow(page, "390px /trips dark");

    await page.getByTestId("notification-bell-button").click();
    await expect(page.getByTestId("notification-drawer")).toBeVisible();
    await assertZeroHorizontalOverflow(page, "390px /trips drawer list dark");

    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();
    await assertZeroHorizontalOverflow(
      page,
      "390px /trips drawer settings dark",
    );

    await page.keyboard.press("Escape");
    await expect(page.getByTestId("notification-drawer")).toHaveCount(0);

    // 3. /trips/[tripId] in Dark theme
    const tripId = await createTripViaUi(page, {
      title: "東京夜航通知檢核",
      destination: "Tokyo",
      startDate: "2026-11-01",
      endDate: "2026-11-03",
    });
    expect(tripId).toBeTruthy();

    await assertBellToolbarAlignment(page, {
      neighborTestId: "trip-search-trigger",
      expectedPx: 28,
    });
    await assertMobilePseudoTouchTarget(page, "notification-bell-button", 44);
    await assertUnreadBadgeNotClipped(page);
    await assertZeroHorizontalOverflow(page, "390px /trips/[tripId] dark");

    await page.getByTestId("notification-bell-button").click();
    await expect(page.getByTestId("notification-drawer")).toBeVisible();
    await assertZeroHorizontalOverflow(
      page,
      "390px /trips/[tripId] drawer list dark",
    );
    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();
    await assertZeroHorizontalOverflow(
      page,
      "390px /trips/[tripId] drawer settings dark",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("notification-drawer")).toHaveCount(0);

    // 4. /trips/[tripId] back to Light theme
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="light"]')
      .click();
    await expect(page.locator("html")).not.toHaveClass(/\bdark\b/);
    await assertBellToolbarAlignment(page, {
      neighborTestId: "trip-search-trigger",
      expectedPx: 28,
    });
    await assertMobilePseudoTouchTarget(page, "notification-bell-button", 44);
    await assertUnreadBadgeNotClipped(page);
    await assertZeroHorizontalOverflow(page, "390px /trips/[tripId] light");

    await page.getByTestId("notification-bell-button").click();
    await expect(page.getByTestId("notification-drawer")).toBeVisible();
    await assertZeroHorizontalOverflow(
      page,
      "390px /trips/[tripId] drawer list light",
    );
    await page.getByTestId("notification-settings-toggle").click();
    await expect(
      page.getByTestId("notification-preferences-panel"),
    ).toBeVisible();
    await assertZeroHorizontalOverflow(
      page,
      "390px /trips/[tripId] drawer settings light",
    );

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
