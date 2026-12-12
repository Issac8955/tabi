import { createId } from "@paralleldrive/cuid2";
import { and, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { tripMembers } from "@/db/schema";
import { auth } from "@/lib/auth";
import {
  createCashKitty,
  createCashKittyContribution,
  deleteCashKitty,
  updateCashKitty,
} from "@/services/cash-kitties";
import {
  createExpense,
  exportTripGroupExpensesCsv,
  getTripExpensesOverview,
} from "@/services/expenses";
import { exportTripJsonBackup } from "@/services/export";
import {
  createUserFxBatch,
  deleteUserFxBatch,
  listUserFxBatches,
  updateUserFxBatch,
} from "@/services/fx-batches";
import {
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import {
  createTripSplitPreset,
  deleteTripSplitPreset,
  listTripSplitPresets,
  updateTripSplitPreset,
} from "@/services/split-presets";
import {
  cloneTripFromBlueprint,
  createTrip,
  setTripArchived,
} from "@/services/trips";
import {
  closeTestDb,
  ensureTestDbMigrated,
  truncateAllTables,
} from "../helpers/db";

let activeHeaders = new Headers();

vi.mock("next/headers", () => ({
  headers: async () => activeHeaders,
  cookies: async () => ({
    getAll: () => [],
    get: () => undefined,
    set: () => undefined,
    delete: () => undefined,
  }),
}));

function extractCookieHeader(response: Response): string {
  return response.headers
    .getSetCookie()
    .map((raw) => raw.split(";")[0]?.trim())
    .filter((pair): pair is string => Boolean(pair))
    .join("; ");
}

async function signUpApiUser(name: string) {
  const email = `m3pr3-${createId()}@example.com`;
  const password = "TabiM3Pr3TestPassword123!";
  const res = await auth.api.signUpEmail({
    body: { email, password, name },
    asResponse: true,
  });
  if (res.status !== 200) {
    throw new Error(`Unexpected signUp status ${res.status}`);
  }
  const json = (await res.json()) as { user: { id: string } };
  return {
    userId: json.user.id,
    headers: new Headers({ cookie: extractCookieHeader(res) }),
  };
}

const OFFLINE_FX_DEPS = {
  fetchFn: (async () =>
    new Response(
      JSON.stringify({
        base: "HKD",
        date: "2026-10-01",
        rates: { JPY: 20, KRW: 180 },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as typeof fetch,
};

describe("M3 PR #3: Cash Kitty, Personal FX Batches, Split Presets & Analytics (integration)", () => {
  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  beforeEach(async () => {
    activeHeaders = new Headers();
    await truncateAllTables();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it("handles Cash Kitty 3 accounting scenarios end-to-end plus 400/409/403/404 guards", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Alice Custodian");
    const editor = await signUpApiUser("Bob Companion");
    const charlie = await signUpApiUser("Charlie Companion");
    const viewer = await signUpApiUser("Dave Viewer");
    const outsider = await signUpApiUser("Outsider");

    const { trip } = await createTrip(owner.userId, {
      title: "北海道公數現金測",
      destination: "Sapporo",
      startDate: "2026-11-01",
      endDate: "2026-11-05",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: charlie.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    // 0. Non-member custodian rejected (400), empty kitty delete succeeds
    await expect(
      createCashKitty(owner.userId, trip.id, {
        name: "Invalid Custodian",
        currency: "JPY",
        custodianUserId: outsider.userId,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    const tempKitty = await createCashKitty(owner.userId, trip.id, {
      name: "臨時袋",
      currency: "HKD",
      custodianUserId: owner.userId,
    });
    expect(await deleteCashKitty(owner.userId, trip.id, tempKitty.id)).toEqual({
      deletedId: tempKitty.id,
    });

    // 1. Create JPY Cash Kitty with Alice as custodian (currency immutable)
    const kitty = await createCashKitty(owner.userId, trip.id, {
      name: "北海道日圓公數袋",
      currency: "JPY",
      custodianUserId: owner.userId,
    });

    await expect(
      updateCashKitty(owner.userId, trip.id, kitty.id, { currency: "USD" }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    // Scenario 1: Alice + Bob each contribute JPY 10,000, kitty spends JPY 12,000 equal split -> Alice refunds Bob JPY 4,000
    await createCashKittyContribution(owner.userId, trip.id, kitty.id, {
      contributorUserId: owner.userId,
      amountMinor: 10_000,
    });
    await createCashKittyContribution(editor.userId, trip.id, kitty.id, {
      contributorUserId: editor.userId,
      amountMinor: 10_000,
    });

    // Deleting a kitty with contributions/expenses returns 409 CONFLICT
    await expect(
      deleteCashKitty(owner.userId, trip.id, kitty.id),
    ).rejects.toMatchObject({ name: "AppError", code: "CONFLICT" });

    const { DELETE: deleteKittyRoute } = await import(
      "@/app/api/trips/[tripId]/kitties/[kittyId]/route"
    );
    activeHeaders = owner.headers;
    const conflictRes = await deleteKittyRoute(
      new Request(`http://localhost/api/trips/${trip.id}/kitties/${kitty.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ tripId: trip.id, kittyId: kitty.id }) },
    );
    expect(conflictRes.status).toBe(409);

    // Mismatched currency or isPersonal=true on kitty expense -> 400
    await expect(
      createExpense(
        owner.userId,
        trip.id,
        {
          title: "Wrong Currency",
          category: "food",
          expenseDate: "2026-11-01",
          kittyId: kitty.id,
          currency: "HKD",
          amountMinor: 1_000,
          isPersonal: false,
          splits: [{ userId: owner.userId }],
        },
        OFFLINE_FX_DEPS,
      ),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    await expect(
      createExpense(
        owner.userId,
        trip.id,
        {
          title: "Personal Forbidden",
          category: "food",
          expenseDate: "2026-11-01",
          kittyId: kitty.id,
          currency: "JPY",
          amountMinor: 1_000,
          isPersonal: true,
          splits: [{ userId: owner.userId }],
        },
        OFFLINE_FX_DEPS,
      ),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    // Valid kitty expense JPY 12,000 split A & B
    const exp1 = await createExpense(
      editor.userId,
      trip.id,
      {
        title: "札幌湯咖哩",
        category: "food",
        expenseDate: "2026-11-01",
        kittyId: kitty.id,
        currency: "JPY",
        amountMinor: 12_000,
        isPersonal: false,
        splitMode: "equal",
        splits: [{ userId: owner.userId }, { userId: editor.userId }],
      },
      OFFLINE_FX_DEPS,
    );
    expect(exp1.kittyId).toBe(kitty.id);
    expect(exp1.paidByUserId).toBe(owner.userId);

    const ov1 = await getTripExpensesOverview(
      owner.userId,
      trip.id,
      OFFLINE_FX_DEPS,
    );
    expect(ov1.cashKitties[0]!.balanceMinor).toBe(8_000);
    expect(ov1.cashKitties[0]!.isOverdrawn).toBe(false);
    const jpyGroup1 = ov1.currencySettlements.find((g) => g.currency === "JPY")!;
    expect(
      jpyGroup1.balances.reduce((acc, b) => acc + b.netMinor, 0),
    ).toBe(0);
    expect(jpyGroup1.transfers).toHaveLength(1);
    expect(jpyGroup1.transfers[0]).toMatchObject({
      fromUserId: owner.userId,
      toUserId: editor.userId,
      amountMinor: 4_000,
    });

    // Scenario 2: Add another JPY 12,000 split A & B -> total spent 24,000 vs contributed 20,000 (overdraft -4,000) -> Bob reimburses Alice 2,000
    await createExpense(
      owner.userId,
      trip.id,
      {
        title: "螃蟹放題",
        category: "food",
        expenseDate: "2026-11-02",
        kittyId: kitty.id,
        currency: "JPY",
        amountMinor: 12_000,
        isPersonal: false,
        splitMode: "equal",
        splits: [{ userId: owner.userId }, { userId: editor.userId }],
      },
      OFFLINE_FX_DEPS,
    );

    const ov2 = await getTripExpensesOverview(
      owner.userId,
      trip.id,
      OFFLINE_FX_DEPS,
    );
    expect(ov2.cashKitties[0]!.balanceMinor).toBe(-4_000);
    expect(ov2.cashKitties[0]!.isOverdrawn).toBe(true);
    const jpyGroup2 = ov2.currencySettlements.find((g) => g.currency === "JPY")!;
    expect(jpyGroup2.transfers).toHaveLength(1);
    expect(jpyGroup2.transfers[0]).toMatchObject({
      fromUserId: editor.userId,
      toUserId: owner.userId,
      amountMinor: 2_000,
    });

    // Viewer & Archived write guards
    await expect(
      createCashKitty(viewer.userId, trip.id, {
        name: "Viewer Blocked",
        currency: "JPY",
        custodianUserId: viewer.userId,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    await setTripArchived(owner.userId, trip.id, true);
    await expect(
      createCashKittyContribution(owner.userId, trip.id, kitty.id, {
        contributorUserId: charlie.userId,
        amountMinor: 5_000,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Outsider -> 404
    await expect(
      getTripExpensesOverview(outsider.userId, trip.id, OFFLINE_FX_DEPS),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
  });

  it("isolates personal FX batches with strict 404 Anti-IDOR, zero-leaks in share/backup/clone, and preserves historical trip FX", async () => {
    const owner = await signUpApiUser("FX Owner");
    const otherUser = await signUpApiUser("FX Other");

    const { trip } = await createTrip(owner.userId, {
      title: "唱錢隔離測試",
      destination: "Tokyo",
      startDate: "2026-12-01",
      endDate: "2026-12-04",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });

    // Add two personal HKD -> JPY batches
    const b1 = await createUserFxBatch(owner.userId, {
      tripId: trip.id,
      baseCurrency: "HKD",
      targetCurrency: "JPY",
      baseAmountMinor: 50_000,
      targetAmountMinor: 10_000,
      exchangedOn: "2026-11-20",
      note: "SECRET_FX_BATCH_SHOP_A",
    });
    await createUserFxBatch(owner.userId, {
      tripId: trip.id,
      baseCurrency: "HKD",
      targetCurrency: "JPY",
      baseAmountMinor: 52_000,
      targetAmountMinor: 10_000,
      exchangedOn: "2026-11-25",
      note: "SECRET_FX_BATCH_SHOP_B",
    });

    const ownerFx = await listUserFxBatches(owner.userId, {
      targetCurrency: "JPY",
    });
    expect(ownerFx.batches).toHaveLength(2);
    expect(ownerFx.summariesByPair[0]?.weightedRate).toBe(0.051);

    // Other user cannot list, update, or delete (strict 404 Anti-IDOR)
    expect((await listUserFxBatches(otherUser.userId)).batches).toHaveLength(0);
    await expect(
      updateUserFxBatch(otherUser.userId, b1.id, { note: "Stolen" }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      deleteUserFxBatch(otherUser.userId, b1.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // HTTP PATCH/DELETE returns 404 across users
    const { PATCH: patchFxRoute, DELETE: deleteFxRoute } = await import(
      "@/app/api/fx-batches/[id]/route"
    );
    activeHeaders = otherUser.headers;
    const crossPatch = await patchFxRoute(
      new Request(`http://localhost/api/fx-batches/${b1.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note: "Stolen" }),
      }),
      { params: Promise.resolve({ id: b1.id }) },
    );
    expect(crossPatch.status).toBe(404);

    const crossDel = await deleteFxRoute(
      new Request(`http://localhost/api/fx-batches/${b1.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ id: b1.id }) },
    );
    expect(crossDel.status).toBe(404);

    // Using weighted rate as single-expense override with saveExchangeRate=false does NOT touch trip locked rates
    await createExpense(
      owner.userId,
      trip.id,
      {
        title: "拉麵單筆實匯",
        category: "food",
        expenseDate: "2026-12-01",
        currency: "JPY",
        amountMinor: 1_000,
        exchangeRateOverride: 0.051,
        saveExchangeRate: false,
        paidByUserId: owner.userId,
        splits: [{ userId: owner.userId }],
      },
      OFFLINE_FX_DEPS,
    );
    const ov = await getTripExpensesOverview(
      owner.userId,
      trip.id,
      OFFLINE_FX_DEPS,
    );
    expect(ov.lockedFxRates["JPY"]).toBeUndefined();

    // Hard Isolation: Public Share, JSON Backup Export, and Blueprint Clone zero-leak FX batches
    const shareRes = await createOrRotateTripPublicShare(owner.userId, trip.id);
    const publicShare = await getPublicSharedTripByToken(shareRes.rawToken);
    expect(JSON.stringify(publicShare)).not.toContain("SECRET_FX_BATCH_SHOP_A");

    const backup = await exportTripJsonBackup(owner.userId, trip.id);
    expect(JSON.stringify(backup)).not.toContain("SECRET_FX_BATCH_SHOP_A");

    const cloned = await cloneTripFromBlueprint(owner.userId, trip.id, {
      startDate: "2027-01-01",
      title: "Cloned FX Trip",
      includePins: true,
      includeBudgetStructure: true,
      includeSharedPacking: true,
    });
    expect(JSON.stringify(cloned)).not.toContain("SECRET_FX_BATCH_SHOP_A");
  });

  it("manages Split Presets safely and strictly excludes is_personal expenses from team analytics & CSV export", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Preset Owner");
    const editor = await signUpApiUser("Preset Editor");
    const outsider = await signUpApiUser("Preset Outsider");

    const { trip } = await createTrip(owner.userId, {
      title: "模板與統計隔離測",
      destination: "Tokyo",
      startDate: "2026-12-01",
      endDate: "2026-12-04",
      timezone: "Asia/Tokyo",
      baseCurrency: "HKD",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: editor.userId,
      role: "editor",
    });

    // Reject outsider in preset memberWeights (400)
    await expect(
      createTripSplitPreset(owner.userId, trip.id, {
        name: "非法模板",
        splitMode: "ratio",
        memberWeights: [{ userId: outsider.userId, weight: 1 }],
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    const preset = await createTripSplitPreset(owner.userId, trip.id, {
      name: "兩人比例 2:1",
      splitMode: "ratio",
      memberWeights: [
        { userId: owner.userId, weight: 2 },
        { userId: editor.userId, weight: 1 },
      ],
    });
    const updatedPreset = await updateTripSplitPreset(
      owner.userId,
      trip.id,
      preset.id,
      { name: "更新後模板" },
    );
    expect(updatedPreset.name).toBe("更新後模板");

    // Simulate departed member graceful filtering
    const leaver = await signUpApiUser("Leaver");
    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: leaver.userId,
      role: "editor",
    });
    const presetWithLeaver = await createTripSplitPreset(owner.userId, trip.id, {
      name: "三人自駕組",
      splitMode: "equal",
      memberWeights: [
        { userId: owner.userId, weight: 1 },
        { userId: leaver.userId, weight: 1 },
      ],
    });
    await db
      .delete(tripMembers)
      .where(eqAndMember(trip.id, leaver.userId));

    const presetsAfterLeave = await listTripSplitPresets(owner.userId, trip.id);
    const cleaned = presetsAfterLeave.find((p) => p.id === presetWithLeaver.id)!;
    expect(cleaned.memberWeights.map((m) => m.userId)).toEqual([owner.userId]);

    expect(
      await deleteTripSplitPreset(owner.userId, trip.id, updatedPreset.id),
    ).toEqual({ deletedId: updatedPreset.id });

    // Create 1 group expense (HKD 200.00) and 1 large personal expense (HKD 5,000.00)
    await createExpense(
      owner.userId,
      trip.id,
      {
        title: "TEAM_GROUP_EXPENSE",
        category: "transit",
        expenseDate: "2026-12-01",
        currency: "HKD",
        amountMinor: 20_000,
        isPersonal: false,
        paidByUserId: owner.userId,
        splits: [{ userId: owner.userId }, { userId: editor.userId }],
      },
      OFFLINE_FX_DEPS,
    );

    await createExpense(
      editor.userId,
      trip.id,
      {
        title: "PERSONAL_PRIVATE_LUXURY",
        category: "shopping",
        expenseDate: "2026-12-02",
        currency: "HKD",
        amountMinor: 500_000,
        isPersonal: true,
        splits: [{ userId: editor.userId }],
      },
      OFFLINE_FX_DEPS,
    );

    const ownerOverview = await getTripExpensesOverview(
      owner.userId,
      trip.id,
      OFFLINE_FX_DEPS,
    );
    expect(ownerOverview.analytics.groupTotalBaseMinor).toBe(20_000);
    expect(ownerOverview.analytics.groupByCategory).toHaveLength(1);
    expect(ownerOverview.analytics.groupByCategory[0]?.category).toBe("transit");
    expect(ownerOverview.analytics.groupByDate).toHaveLength(1);

    const { csv } = await exportTripGroupExpensesCsv(
      editor.userId,
      trip.id,
      OFFLINE_FX_DEPS,
    );
    expect(csv).toContain("TEAM_GROUP_EXPENSE");
    expect(csv).not.toContain("PERSONAL_PRIVATE_LUXURY");
  });
});

function eqAndMember(tripId: string, userId: string) {
  return and(eq(tripMembers.tripId, tripId), eq(tripMembers.userId, userId));
}
