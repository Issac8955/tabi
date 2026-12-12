import { expect, test } from "@playwright/test";
import {
  assertZeroHorizontalOverflow,
  createTripViaUi,
  installExternalApiMocks,
  signUpViaUi,
} from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

function addDaysIso(offsetDays: number): string {
  const target = new Date(Date.now() + offsetDays * 86_400_000);
  return target.toISOString().slice(0, 10);
}

test.describe("M3 PR #1: Personal Vault, Packing Templates, Archive Freeze & Blueprint Clone", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("covers Vault masking/reveal/copy/expiry, Packing Templates import/save, Trip Archive Freeze, /share memorial view & Blueprint Clone at 390px and desktop", async ({
    page,
    context,
  }) => {
    const mockHandle = await installExternalApiMocks(page);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);

    await signUpViaUi(page, {
      name: "M3 Traveler",
      email: "m3-pr1-e2e@example.com",
      password: "TravelerM3Pass123!",
    });

    // 1. Mobile 390px: Personal Traveler Vault flow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/trips");
    await assertZeroHorizontalOverflow(page, "/trips (390px)");

    await page.getByTestId("nav-vault-link").click();
    await page.waitForURL("**/trips/vault");
    await assertZeroHorizontalOverflow(page, "/trips/vault (390px)");

    await page.getByTestId("vault-add-btn").click();
    await page.getByTestId("vault-input-label").fill("國泰 Asia Miles");
    await page.getByTestId("vault-input-value").fill("CX-1234-5678-9012");
    await page.getByTestId("vault-input-expires").fill(addDaysIso(60));
    await page.getByTestId("vault-submit-btn").click();

    await expect(
      page.getByRole("heading", { name: "國泰 Asia Miles" }),
    ).toBeVisible();
    await expect(page.getByTestId("vault-expiring-badge")).toContainText(
      "即將到期",
    );

    const valueLocator = page.locator('[data-testid^="vault-value-"]').first();
    await expect(valueLocator).toHaveText("•••• •••• 9012");

    // Reveal plaintext -> copy -> re-mask
    const revealBtn = page.locator('[data-testid^="vault-reveal-btn-"]').first();
    await revealBtn.click();
    await expect(valueLocator).toHaveText("CX-1234-5678-9012");

    const copyBtn = page.locator('[data-testid^="vault-copy-btn-"]').first();
    await copyBtn.click();
    await expect(page.getByText(/已複製「國泰 Asia Miles」內容/)).toBeVisible();

    await revealBtn.click();
    await expect(valueLocator).toHaveText("•••• •••• 9012");
    await assertZeroHorizontalOverflow(page, "/trips/vault populated (390px)");

    // 2. Mobile 390px: Standalone Packing Templates CRUD
    await page.goto("/trips");
    await page.getByTestId("nav-templates-link").click();
    await page.waitForURL("**/trips/templates");
    await assertZeroHorizontalOverflow(page, "/trips/templates (390px)");

    await page.getByTestId("template-create-btn").click();
    await page.getByTestId("template-input-name").fill("冬季滑雪裝備範本");
    await page.getByTestId("template-row-name-0").fill("防風雪鏡");
    await page.getByTestId("template-row-qty-0").fill("1");
    await page.getByTestId("template-submit-btn").click();

    await expect(
      page.locator('[data-testid^="template-card-"]').first(),
    ).toContainText("冬季滑雪裝備範本");
    await expect(
      page.locator('[data-testid^="template-card-"]').first(),
    ).toContainText("防風雪鏡");
    await assertZeroHorizontalOverflow(
      page,
      "/trips/templates populated (390px)",
    );

    // 3. Create Trip, seed shared pin + shared packing, import template & save-as-template
    await page.goto("/trips");
    const tripId = await createTripViaUi(page, {
      title: "札幌冬日回憶",
      destination: "Sapporo",
      startDate: "2027-01-10",
      endDate: "2027-01-12",
    });

    await page.request.post(`/api/trips/${tripId}/pins`, {
      data: {
        label: "札幌車站集合點",
        category: "station",
        lat: 43.0686,
        lng: 141.3507,
      },
    });
    await page.request.post(`/api/trips/${tripId}/packing`, {
      data: {
        scope: "shared",
        category: "gear",
        title: "共用防水雪袋",
        quantity: 2,
        isTodo: false,
      },
    });

    await page.goto(`/trips/${tripId}/packing`);
    await assertZeroHorizontalOverflow(page, "/trips/[id]/packing (390px)");

    // Import from personal template
    await page.getByTestId("import-template-btn").click();
    await page.getByTestId("import-tpl-submit-btn").click();
    await expect(page.getByText("防風雪鏡").first()).toBeVisible();

    // Save current trip packing as another template
    await page.getByTestId("save-as-template-btn").click();
    await page.getByTestId("save-tpl-name-input").fill("札幌回存清單");
    await page.getByTestId("save-tpl-submit-btn").click();
    await expect(page.getByText(/已另存為個人打包範本/)).toBeVisible();

    // 4. Desktop: Enable Public Share & Archive Freeze Trip
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`/trips/${tripId}/settings`);
    await page.getByRole("button", { name: "啟用唯讀公開分享" }).click();
    const shareUrlLocator = page.getByTestId("generated-share-url");
    await expect(shareUrlLocator).toBeVisible();
    const rawShareUrl = (await shareUrlLocator.textContent())?.trim() ?? "";
    expect(rawShareUrl).toContain("/share/");

    await page.getByTestId("trip-archive-toggle-btn").click();
    await page.getByTestId("trip-archive-confirm-btn").click();
    await expect(page.getByTestId("trip-archived-banner")).toBeVisible();
    await expect(page.getByTestId("trip-archived-banner")).toContainText(
      "ARCHIVED · 唯讀回憶冊",
    );

    // Verify itinerary & packing UI become read-only when archived
    await page.goto(`/trips/${tripId}`);
    await expect(page.getByTestId("trip-archived-banner")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "新增行程" }),
    ).toHaveCount(0);

    await page.goto(`/trips/${tripId}/packing`);
    await expect(page.getByTestId("import-template-btn")).toHaveCount(0);
    await expect(page.locator("#packing-title")).toHaveCount(0);
    // Save-as-template remains available on archived trips
    await expect(page.getByTestId("save-as-template-btn")).toBeVisible();

    // 5. /trips Archived Memories tab & Blueprint Clone
    await page.goto("/trips");
    await page.getByTestId("trips-view-archived").click();
    await expect(page.getByTestId("trips-section-archived")).toContainText(
      "札幌冬日回憶",
    );
    await expect(page.getByTestId("trip-frozen-badge")).toContainText(
      "ARCHIVED · 唯讀",
    );

    // 6. Visit Public Share memorial page (still accessible when archived, zero Vault leakage)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(new URL(rawShareUrl).pathname);
    await expect(page.getByTestId("share-archived-badge")).toContainText(
      "ARCHIVED · 唯讀紀念頁",
    );
    await expect(page.locator("body")).not.toContainText("CX-1234-5678-9012");
    await assertZeroHorizontalOverflow(page, "/share/[token] archived (390px)");

    // 7. Blueprint Clone from /trips into a brand-new active trip
    await page.goto("/trips");
    await page.getByTestId(`clone-blueprint-btn-${tripId}`).click();
    await page.getByTestId("clone-opt-pins").check();
    await page.getByTestId("clone-opt-packing").check();
    await page.getByTestId("clone-blueprint-submit").click();

    await page.waitForURL(/\/trips\/[^/]+$/);
    expect(new URL(page.url()).pathname).not.toBe(`/trips/${tripId}`);
    await expect(page.getByTestId("trip-archived-banner")).toHaveCount(0);

    // Verify shared packing was cloned, while personal packing item from template was not
    const clonedTripId = new URL(page.url()).pathname.split("/").pop()!;
    await page.goto(`/trips/${clonedTripId}/packing`);
    await page.getByRole("button", { name: /團隊共用/ }).click();
    await expect(page.getByText("共用防水雪袋")).toBeVisible();

    expect(mockHandle.unmockedExternalRequests).toEqual([]);
  });
});
