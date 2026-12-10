import { expect, type BrowserContext, type Page } from "@playwright/test";

// Valid 1x1 transparent PNG
export const ONE_BY_ONE_TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

export interface ExternalMockHandle {
  unmockedExternalRequests: string[];
}

/**
 * Intercepts all external HTTP targets (Open-Meteo forecast & archive, Frankfurter FX,
 * OpenStreetMap tiles, and Google Maps short links) so CI Playwright runs remain 100% offline-safe
 * with zero real external network requests.
 */
export async function installExternalApiMocks(
  target: Page | BrowserContext,
): Promise<ExternalMockHandle> {
  const unmockedExternalRequests: string[] = [];

  target.on("request", (req) => {
    const urlStr = req.url();
    if (!urlStr.startsWith("http://") && !urlStr.startsWith("https://")) {
      return;
    }
    try {
      const parsed = new URL(urlStr);
      const isLocal =
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "::1";
      if (isLocal) {
        return;
      }
      const isAllowedExternal =
        parsed.hostname === "api.open-meteo.com" ||
        parsed.hostname === "archive-api.open-meteo.com" ||
        parsed.hostname === "api.frankfurter.dev" ||
        parsed.hostname === "tile.openstreetmap.org" ||
        parsed.hostname.endsWith(".tile.openstreetmap.org") ||
        parsed.hostname === "maps.app.goo.gl" ||
        parsed.hostname === "goo.gl";
      if (!isAllowedExternal) {
        unmockedExternalRequests.push(urlStr);
      }
    } catch {
      // Ignore malformed URLs
    }
  });

  await mockOpenStreetMapTiles(target);

  await target.route("https://api.open-meteo.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ daily: { time: [] } }),
    });
  });

  await target.route("https://archive-api.open-meteo.com/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({ daily: { time: [] } }),
    });
  });

  await target.route("https://api.frankfurter.dev/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: JSON.stringify({
        base: "HKD",
        date: "2026-12-09",
        rates: { JPY: 20, USD: 0.128 },
      }),
    });
  });

  await target.route("https://maps.app.goo.gl/**", async (route) => {
    await route.fulfill({
      status: 302,
      headers: {
        location: "https://www.google.com/maps/place/Tokyo/@35.6762,139.6503,15z",
      },
      body: "",
    });
  });

  await target.route("https://goo.gl/**", async (route) => {
    await route.fulfill({
      status: 302,
      headers: {
        location: "https://www.google.com/maps/place/Tokyo/@35.6762,139.6503,15z",
      },
      body: "",
    });
  });

  return { unmockedExternalRequests };
}

export async function assertZeroHorizontalOverflow(
  page: Page,
  routeLabel: string,
): Promise<void> {
  const fitsWidth = await page.evaluate(
    () =>
      document.documentElement.scrollWidth <=
      document.documentElement.clientWidth + 1,
  );
  expect(fitsWidth, `Route ${routeLabel} overflowed 390px width`).toBe(true);
}

export async function mockOpenStreetMapTiles(
  target: Page | BrowserContext,
): Promise<void> {
  await target.route("https://*.tile.openstreetmap.org/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: ONE_BY_ONE_TRANSPARENT_PNG,
    });
  });

  await target.route("https://tile.openstreetmap.org/**", async (route) => {
    await route.fulfill({
      status: 200,
      contentType: "image/png",
      body: ONE_BY_ONE_TRANSPARENT_PNG,
    });
  });
}

export async function signUpViaUi(
  page: Page,
  params: {
    name: string;
    email: string;
    password: string;
    visitHome?: boolean;
  },
): Promise<void> {
  if (params.visitHome !== false) {
    await page.goto("/");
  }

  await page.getByRole("tab", { name: "註冊" }).click();
  await page.locator("#signup-name").fill(params.name);
  await page.locator("#signup-email").fill(params.email);
  await page.locator("#signup-password").fill(params.password);
  await page.getByRole("button", { name: "建立旅本帳號" }).click();

  await page.waitForURL((url) => url.pathname !== "/", { timeout: 15_000 });
}

export async function signInViaUi(
  page: Page,
  params: {
    email: string;
    password: string;
    visitHome?: boolean;
  },
): Promise<void> {
  if (params.visitHome) {
    await page.goto("/");
  }

  await page.getByRole("tab", { name: "登入" }).click();
  await page.locator("#signin-email").fill(params.email);
  await page.locator("#signin-password").fill(params.password);
  await page.getByRole("button", { name: "登入查看行程" }).click();

  await page.waitForURL((url) => url.pathname !== "/", { timeout: 15_000 });
}

export async function createTripViaUi(
  page: Page,
  params: {
    title: string;
    destination: string;
    startDate?: string;
    endDate?: string;
  },
): Promise<string> {
  await page.getByRole("button", { name: "建立新旅程" }).first().click();
  await page.locator("#create-trip-title").fill(params.title);
  await page.locator("#create-trip-destination").fill(params.destination);

  if (params.startDate) {
    await page.locator("#create-trip-start-date").fill(params.startDate);
  }
  if (params.endDate) {
    await page.locator("#create-trip-end-date").fill(params.endDate);
  }

  await page.getByRole("button", { name: "建立旅程" }).click();
  await page.waitForURL(/\/trips\/[^/]+$/, { timeout: 15_000 });

  const match = /\/trips\/([^/?#]+)$/.exec(new URL(page.url()).pathname);
  if (!match?.[1]) {
    throw new Error(`Failed to extract tripId from URL: ${page.url()}`);
  }
  return match[1];
}
