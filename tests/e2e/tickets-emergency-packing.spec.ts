import { expect, test } from "@playwright/test";
import { createTripViaUi, signUpViaUi } from "./helpers/browser";
import { closeE2eDb, truncateAllE2eTables } from "./helpers/db";

test.describe("PR #4: multi-format barcodes (.scanner-safe), packing checklist, emergency card & 390px layout", () => {
  test.beforeEach(async () => {
    await truncateAllE2eTables();
  });

  test.afterAll(async () => {
    await closeE2eDb();
  });

  test("renders Code 128 & PDF417 scanner-safe barcodes in dark mode, saves packing/emergency data, and maintains 390px zero overflow", async ({
    page,
  }) => {
    await signUpViaUi(page, {
      name: "PR4 Traveler",
      email: "pr4-e2e@example.com",
      password: "TravelerPass123!",
    });

    const tripId = await createTripViaUi(page, {
      title: "北海道票證與準備總測",
      destination: "Sapporo",
      startDate: "2026-12-10",
      endDate: "2026-12-14",
    });

    // 1. Create Code 128 Flight Boarding Pass & PDF417 Hotel Check-In Ticket
    await page.goto(`/trips/${tripId}/tickets`);

    await page.getByRole("button", { name: "新增票證" }).click();
    await page.locator("#ticket-title").fill("NH051 東京飛札幌");
    await page.locator("#ticket-provider").fill("ANA 全日空");
    await page.locator("#ticket-pnr").fill("ANA051");
    await page.locator("#ticket-flight-terminal").fill("T2");
    await page.locator("#ticket-flight-gate").fill("G55");
    await page.locator("#ticket-flight-seat").fill("12A");
    await page.locator("#ticket-flight-baggage").fill("23kg x 2");
    await page.getByRole("button", { name: "Code 128", exact: true }).click();
    await page.locator("#ticket-qr-payload").fill("ANA051-HND-CTS-12A");
    await page.getByRole("button", { name: "加入票證庫" }).click();

    await expect(page.getByText("NH051 東京飛札幌")).toBeVisible();
    await expect(page.getByText("G55")).toBeVisible();

    await page.getByRole("button", { name: "新增票證" }).click();
    await page.locator("#ticket-type").click();
    await page.getByRole("option", { name: "住宿預訂" }).click();
    await page.locator("#ticket-title").fill("JR Tower 札幌飯店");
    await page.locator("#ticket-hotel-ref").fill("HTL-8899");
    await page.locator("#ticket-hotel-pin").fill("#4488*");
    await page.locator("#ticket-hotel-checkin").fill("15:00");
    await page.locator("#ticket-hotel-checkout").fill("11:00");
    await page.getByRole("button", { name: "PDF417", exact: true }).click();
    await page.locator("#ticket-qr-payload").fill("JR-TOWER-HTL-8899");
    await page.getByRole("button", { name: "加入票證庫" }).click();

    await expect(page.getByText("JR Tower 札幌飯店")).toBeVisible();
    await expect(page.getByText("#4488*")).toBeVisible();

    // Switch to Night Flight Dark Mode and verify fullscreen .scanner-safe pure white surface
    await page
      .getByTestId("theme-switcher")
      .first()
      .locator('[data-theme-option="dark"]')
      .click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
    await page.waitForTimeout(250);

    const barcodeButtons = page.getByRole("button", { name: "出示票證／條碼" });
    expect(await barcodeButtons.count()).toBe(2);

    // Check first ticket barcode (Code 128)
    await barcodeButtons.nth(0).click();
    const scannerSafe = page.getByTestId("ticket-scanner-safe");
    await expect(scannerSafe).toBeVisible();
    const bg0 = await scannerSafe.evaluate(
      (el) => window.getComputedStyle(el).backgroundColor,
    );
    expect(bg0).toBe("rgb(255, 255, 255)");
    const svg0 = page.getByTestId("ticket-barcode-svg");
    await expect(svg0).toBeVisible();
    expect(await svg0.locator("path").count()).toBeGreaterThan(0);
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();

    // Check second ticket barcode (PDF417)
    await barcodeButtons.nth(1).click();
    const bg1 = await page
      .getByTestId("ticket-scanner-safe")
      .evaluate((el) => window.getComputedStyle(el).backgroundColor);
    expect(bg1).toBe("rgb(255, 255, 255)");
    expect(
      await page.getByTestId("ticket-barcode-svg").locator("path").count(),
    ).toBeGreaterThan(0);
    await page.getByRole("button", { name: "關閉票證出示卡" }).click();

    // 2. Emergency Card & Quick Links (verify invalid protocol blocked + valid tel/links saved)
    await page.getByRole("button", { name: "緊急小卡" }).click();
    await page.getByRole("button", { name: "編輯資訊" }).click();

    await page.locator("#emergency-policy").fill("TRV-2026-SAPPORO");
    await page.locator("#emergency-medical").fill("119");
    await page.locator("#emergency-police").fill("110");
    await page.locator("#emergency-dietary").fill("同行人員不吃甲殼類海鮮");

    await page.getByRole("button", { name: /常用連結/ }).click();
    await page.getByRole("button", { name: "新增連結" }).click();
    await page.getByLabel("連結標題 1").fill("XSS 測試");
    await page.getByLabel("連結網址 1").fill("javascript:alert(1)");
    await page.getByRole("button", { name: "儲存設定" }).click();

    await expect(
      page.getByText("常用連結僅允許 http:// 或 https:// 開頭的合法網址"),
    ).toBeVisible();

    await page.getByLabel("連結標題 1").fill("Visit Japan Web");
    await page.getByLabel("連結網址 1").fill("https://vjw-lp.digital.go.jp/");
    await page.getByRole("button", { name: "儲存設定" }).click();

    await expect(page.getByTestId("quick-links-view")).toBeVisible();
    const safeLink = page.getByRole("link", { name: /Visit Japan Web/ });
    await expect(safeLink).toHaveAttribute(
      "href",
      "https://vjw-lp.digital.go.jp/",
    );
    await expect(safeLink).toHaveAttribute("rel", /noopener/);
    await expect(safeLink).toHaveAttribute("rel", /noreferrer/);

    await page.getByRole("button", { name: "緊急小卡" }).last().click();
    await expect(page.locator('a[href="tel:119"]')).toBeVisible();
    await expect(page.locator('a[href="tel:110"]')).toBeVisible();
    await expect(page.getByText("同行人員不吃甲殼類海鮮")).toBeVisible();
    await page.keyboard.press("Escape");

    // 3. Packing Checklist: personal gear + shared pre-trip todo + toggle + reload persistence
    await page.getByRole("link", { name: "準備" }).click();
    await page.waitForURL((u) => u.pathname === `/trips/${tripId}/packing`);

    await page.locator("#packing-title").fill("Gore-Tex 防水雪靴");
    await page.getByRole("button", { name: "加入個人裝備" }).click();
    await expect(page.getByText("Gore-Tex 防水雪靴")).toBeVisible();

    await page.getByRole("button", { name: /團隊共用＋行前待辦/ }).click();
    await page.locator("#packing-title").fill("領取機場 Wifi 分享器");
    await page.getByRole("button", { name: "標記為行前待辦" }).click();
    await page.getByRole("button", { name: "加入團隊項目" }).click();
    await expect(page.getByText("領取機場 Wifi 分享器")).toBeVisible();

    await page
      .getByRole("button", { name: "勾選 領取機場 Wifi 分享器" })
      .click();
    await expect(
      page.getByRole("button", { name: "取消勾選 領取機場 Wifi 分享器" }),
    ).toBeVisible();

    await page.reload();
    await expect(page.getByText("Gore-Tex 防水雪靴")).toBeVisible();
    await page.getByRole("button", { name: /團隊共用＋行前待辦/ }).click();
    await expect(
      page.getByRole("button", { name: "取消勾選 領取機場 Wifi 分享器" }),
    ).toBeVisible();

    // 4. Mobile 390px Zero Horizontal Overflow Audit
    await page.setViewportSize({ width: 390, height: 844 });
    const packingOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(packingOverflow).toBe(false);

    // Emergency modal at 390px
    await page.getByRole("button", { name: "緊急小卡" }).click();
    await expect(page.getByTestId("emergency-card-view")).toBeVisible();
    const emergencyOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(emergencyOverflow).toBe(false);
    await page.keyboard.press("Escape");

    // Boarding pass cards at 390px
    await page.goto(`/trips/${tripId}/tickets`);
    await expect(page.getByText("NH051 東京飛札幌")).toBeVisible();
    const ticketsOverflow = await page.evaluate(
      () =>
        document.documentElement.scrollWidth >
        document.documentElement.clientWidth + 1,
    );
    expect(ticketsOverflow).toBe(false);
  });
});
