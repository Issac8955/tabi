import type { BrowserContext, Page } from "@playwright/test";

// Valid 1x1 transparent PNG
export const ONE_BY_ONE_TRANSPARENT_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  "base64",
);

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
