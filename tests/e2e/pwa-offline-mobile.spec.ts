import { expect, test } from "@playwright/test";
import { createTripViaUi, signInViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("PWA offline cache, sign-out purge & 390px mobile responsiveness", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("caches Today View & QR tickets offline, purges client storage on sign-out, and fits 390px viewport", async ({
    browser,
    context,
    page,
  }) => {
    const email = "pwa-traveler@example.com";
    const password = "TravelerPass123!";

    await signUpViaUi(page, {
      name: "PWA Traveler",
      email,
      password,
    });

    const tripId = await createTripViaUi(page, {
      title: "離線測試之旅",
      destination: "Tokyo",
    });

    // Add scheduled item and ticket with QR payload
    await page.getByRole("button", { name: "新增行程項目" }).click();
    await page.locator("#item-title").fill("東京鐵塔夜景");
    await page.locator("#item-local-address").fill("東京都港区芝公園4-2-8");
    await page.getByRole("button", { name: "加入行程" }).click();
    await expect(page.getByText("東京鐵塔夜景")).toBeVisible();

    await page.goto(`/trips/${tripId}/tickets`);
    await page.getByRole("button", { name: "新增票證" }).click();
    await page.locator("#ticket-title").fill("CX504 登機證");
    await page.locator("#ticket-pnr").fill("CX504OK");
    await page.locator("#ticket-qr-payload").fill("M1TEST/USER CX504OK");
    await page.getByRole("button", { name: "加入票證庫" }).click();
    await expect(page.getByText("CX504 登機證")).toBeVisible();
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-tickets-count",
      "1",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();

    // Visit Today View to ensure itinerary snapshot & active SW control
    await page.goto(`/trips/${tripId}/today`);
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

    const swCacheNames = await page.evaluate(async () =>
      "caches" in window ? await window.caches.keys() : [],
    );
    expect(swCacheNames).toContain("tabi-cache-v2.0.0");
    expect(swCacheNames).toContain("tabi-shell-v2.0.0");

    // Also visit Tickets again before going offline so mutations button disabling can be checked
    await page.goto(`/trips/${tripId}/tickets`);
    await expect(page.getByTestId("trip-offline-sync-bar")).toHaveAttribute(
      "data-sync-state",
      "saved",
    );
    await expect(page.getByText(/離線快照已保存/)).toBeVisible();

    // Simulate network loss
    await context.setOffline(true);

    await expect(page.getByText(/離線模式・最後同步/)).toBeVisible();
    await expect(page.getByRole("button", { name: "新增票證" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "編輯" })).toBeDisabled();
    await expect(page.getByRole("button", { name: "刪除" })).toBeDisabled();

    // Offline fullscreen vector QR still opens cleanly
    await page.getByRole("button", { name: "出示票證／QR" }).click();
    await expect(page.getByTestId("ticket-qr-svg")).toBeVisible();
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();

    // Navigating while offline serves precached /offline viewer with cached itinerary & QR
    await page.goto("/offline");
    await expect(page.getByText("TABI · OFFLINE PASS")).toBeVisible();
    await expect(page.getByText("離線測試之旅")).toBeVisible();
    await expect(page.getByText("東京鐵塔夜景").first()).toBeVisible();

    await page.getByRole("button", { name: /票務與 QR 碼/ }).click();
    await page.getByRole("button", { name: "出示票證／QR" }).click();
    await expect(page.getByTestId("ticket-qr-svg")).toBeVisible();
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();

    // Restore network and sign out -> must wipe IndexedDB, tabi localStorage & ALL Cache Storage
    await context.setOffline(false);
    await page.goto("/trips");
    await page.evaluate(async () => {
      if ("caches" in window) {
        const extra = await window.caches.open("legacy-temp-cache");
        await extra.put("/__temp", new Response("ok"));
      }
    });
    await page.getByRole("button", { name: "登出" }).click();
    await page.waitForURL((url) => url.pathname === "/");

    const clientStorageAudit = await page.evaluate(async () => {
      const localKeys = Object.keys(window.localStorage).filter((k) =>
        k.startsWith("tabi:offline:"),
      );
      const cacheKeys =
        "caches" in window ? await window.caches.keys() : [];

      const idbRemaining = await new Promise<number>((resolve) => {
        if (typeof indexedDB === "undefined") {
          resolve(0);
          return;
        }
        const req = indexedDB.open("tabi-offline-v1");
        req.onupgradeneeded = () => {
          // Database did not exist (was deleted on sign-out)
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

      return { localKeys, cacheKeys, idbRemaining };
    });

    expect(clientStorageAudit.localKeys).toEqual([]);
    expect(clientStorageAudit.cacheKeys).toEqual([]);
    expect(clientStorageAudit.idbRemaining).toBe(0);

    // 390px mobile responsiveness check across core routes
    const mobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });
    const mobilePage = await mobileContext.newPage();

    await mobilePage.goto("/");
    expect(
      await mobilePage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      ),
    ).toBe(true);

    await signInViaUi(mobilePage, { email, password });

    const routesToCheck = [
      "/trips",
      `/trips/${tripId}`,
      `/trips/${tripId}/today`,
      `/trips/${tripId}/tickets`,
    ];

    for (const route of routesToCheck) {
      await mobilePage.goto(route);
      await mobilePage.waitForLoadState("networkidle");
      const fitsWidth = await mobilePage.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth + 1,
      );
      expect(fitsWidth, `Route ${route} overflowed 390px width`).toBe(true);
    }

    await mobileContext.close();
  });
});
