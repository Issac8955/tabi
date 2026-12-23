import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDb } from "@/db";
import { tripActivityLogs, tripMembers, tripTransitLegs } from "@/db/schema";
import { auth } from "@/lib/auth";
import { createItineraryItem, getTripItinerary } from "@/services/itinerary";
import {
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import {
  applyBackupTransitLeg,
  deleteTripTransitLeg,
  listTripTransitLegs,
  upsertTripTransitLeg,
} from "@/services/transit-legs";
import { createTrip, setTripArchived } from "@/services/trips";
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
  const email = `m3pr45-${createId()}@example.com`;
  const password = "TabiM3Pr45TestPassword123!";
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

describe("M3 PR #4.5: Transit Legs & Atomic Backup Shift (integration)", () => {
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

  it("supports upsert/list/delete via service and HTTP API while enforcing RBAC, archived read-only, same-item, and cross-trip guards", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Transit Owner");
    const editor = await signUpApiUser("Transit Editor");
    const viewer = await signUpApiUser("Transit Viewer");
    const outsider = await signUpApiUser("Transit Outsider");

    const { trip, days } = await createTrip(owner.userId, {
      title: "北海道轉乘測試",
      destination: "Hokkaido",
      startDate: "2026-12-20",
      endDate: "2026-12-22",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    const { trip: otherTrip, days: otherDays } = await createTrip(
      outsider.userId,
      {
        title: "他人旅程",
        destination: "Kyoto",
        startDate: "2026-12-20",
        endDate: "2026-12-21",
        timezone: "Asia/Tokyo",
        baseCurrency: "JPY",
      },
    );

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    const itemA = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "札幌車站",
      startTime: "08:30",
      endTime: "09:00",
      lat: 43.0686,
      lng: 141.3508,
    });
    const itemB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "美瑛青池",
      startTime: "11:00",
      endTime: "12:00",
      lat: 43.4936,
      lng: 142.6141,
    });
    const foreignItem = await createItineraryItem(
      outsider.userId,
      otherTrip.id,
      {
        tripDayId: otherDays[0]!.id,
        status: "scheduled",
        category: "attraction",
        title: "清水寺",
      },
    );

    // Same item rejected (400)
    await expect(
      upsertTripTransitLeg(editor.userId, trip.id, {
        fromItemId: itemA.id,
        toItemId: itemA.id,
        mode: "transit",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    // Cross-trip item rejected (404)
    await expect(
      upsertTripTransitLeg(editor.userId, trip.id, {
        fromItemId: itemA.id,
        toItemId: foreignItem.id,
        mode: "transit",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Non-member -> 404, Viewer -> 403
    await expect(
      listTripTransitLegs(outsider.userId, trip.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      upsertTripTransitLeg(viewer.userId, trip.id, {
        fromItemId: itemA.id,
        toItemId: itemB.id,
        mode: "transit",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // HTTP PUT creates with auto-derived estimatedMinutes
    const { GET: getRoute, PUT: putRoute } = await import(
      "@/app/api/trips/[tripId]/transit-legs/route"
    );
    const { DELETE: deleteRoute } = await import(
      "@/app/api/trips/[tripId]/transit-legs/[legId]/route"
    );

    activeHeaders = editor.headers;
    const putRes1 = await putRoute(
      new Request(`http://localhost/api/trips/${trip.id}/transit-legs`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromItemId: itemA.id,
          toItemId: itemB.id,
          mode: "transit",
          lineName: "JR 函館本線",
          platform: "5號月台",
          departureStation: "札幌站",
          departureStationLocal: "札幌駅",
          arrivalStation: "美瑛站前",
          arrivalStationLocal: "美瑛駅前",
          plannedDepartureTime: "09:10",
          plannedArrivalTime: "10:40",
          fareNote: "¥2,500",
          note: "PRIVATE_INTERNAL_TRANSFER_NOTE",
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(putRes1.status).toBe(200);
    const putJson1 = (await putRes1.json()) as {
      data: { leg: { id: string; estimatedMinutes: number | null } };
    };
    expect(putJson1.data.leg.estimatedMinutes).toBe(90);

    // HTTP PUT upsert updates the same row (no duplicate)
    const putRes2 = await putRoute(
      new Request(`http://localhost/api/trips/${trip.id}/transit-legs`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromItemId: itemA.id,
          toItemId: itemB.id,
          mode: "shuttle",
          lineName: "美瑛白金溫泉線巴士",
          platform: "站前 3號乘車處",
          departureStation: "札幌站",
          departureStationLocal: "札幌駅",
          arrivalStation: "美瑛站前",
          arrivalStationLocal: "美瑛駅前",
          plannedDepartureTime: "09:15",
          plannedArrivalTime: "10:35",
          backupDepartureTime: "09:45",
          backupArrivalTime: "11:05",
          estimatedMinutes: 85,
          fareNote: "¥750 / IC卡可",
          note: "PRIVATE_INTERNAL_TRANSFER_NOTE",
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(putRes2.status).toBe(200);
    const putJson2 = (await putRes2.json()) as {
      data: { leg: { id: string; mode: string; estimatedMinutes: number } };
    };
    expect(putJson2.data.leg.id).toBe(putJson1.data.leg.id);
    expect(putJson2.data.leg.mode).toBe("shuttle");
    expect(putJson2.data.leg.estimatedMinutes).toBe(85);

    // Viewer can GET
    activeHeaders = viewer.headers;
    const getRes = await getRoute(
      new Request(`http://localhost/api/trips/${trip.id}/transit-legs`),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      data: { transitLegs: Array<{ id: string }> };
    };
    expect(getJson.data.transitLegs).toHaveLength(1);

    // Public share exposes read-only summary WITHOUT private note or backup times
    const { rawToken } = await createOrRotateTripPublicShare(
      owner.userId,
      trip.id,
    );
    const publicShare = await getPublicSharedTripByToken(rawToken);
    expect(publicShare.transitLegs).toHaveLength(1);
    expect(publicShare.transitLegs[0]!.lineName).toBe("美瑛白金溫泉線巴士");
    const serializedShare = JSON.stringify(publicShare);
    expect(serializedShare).not.toContain("PRIVATE_INTERNAL_TRANSFER_NOTE");
    expect(serializedShare).not.toContain("backupDepartureTime");
    expect(serializedShare).not.toContain("backupArrivalTime");

    // Archived trip allows GET (200) but blocks PUT and DELETE (403)
    await setTripArchived(owner.userId, trip.id, true);
    expect(await listTripTransitLegs(viewer.userId, trip.id)).toHaveLength(1);
    await expect(
      upsertTripTransitLeg(editor.userId, trip.id, {
        fromItemId: itemA.id,
        toItemId: itemB.id,
        mode: "taxi",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
    await expect(
      deleteTripTransitLeg(editor.userId, trip.id, putJson2.data.leg.id),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Unarchive & verify DELETE works
    await setTripArchived(owner.userId, trip.id, false);
    activeHeaders = editor.headers;
    const delRes = await deleteRoute(
      new Request(
        `http://localhost/api/trips/${trip.id}/transit-legs/${putJson2.data.leg.id}`,
        { method: "DELETE" },
      ),
      { params: Promise.resolve({ tripId: trip.id, legId: putJson2.data.leg.id }) },
    );
    expect(delRes.status).toBe(200);
    expect(await listTripTransitLegs(owner.userId, trip.id)).toHaveLength(0);
  });

  it("atomically switches backup transit leg and triggers ADR-3 ripple shift, rolling back completely on 409 conflict", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Backup Owner");
    const editor = await signUpApiUser("Backup Editor");
    const viewer = await signUpApiUser("Backup Viewer");

    const { trip, days } = await createTrip(owner.userId, {
      title: "原子備用班次測試",
      destination: "Hokkaido",
      startDate: "2026-12-23",
      endDate: "2026-12-24",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    const dayId = days[0]!.id;
    const itemA = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: dayId,
      status: "scheduled",
      category: "attraction",
      title: "札幌車站",
      startTime: "08:30",
      endTime: "09:00",
    });
    const itemB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: dayId,
      status: "scheduled",
      category: "attraction",
      title: "美瑛四季彩之丘",
      startTime: "10:00",
      endTime: "11:00",
      isTimeLocked: false,
    });
    const itemC = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: dayId,
      status: "scheduled",
      category: "food",
      title: "預約餐廳",
      startTime: "11:15",
      endTime: "12:15",
      isTimeLocked: true,
    });
    const itemD = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: dayId,
      status: "scheduled",
      category: "attraction",
      title: "白鬚瀑布",
      startTime: "23:15",
      endTime: "23:45",
      isTimeLocked: false,
    });

    const leg = await upsertTripTransitLeg(editor.userId, trip.id, {
      fromItemId: itemA.id,
      toItemId: itemB.id,
      mode: "transit",
      lineName: "JR 富良野線",
      plannedDepartureTime: "09:00",
      plannedArrivalTime: "09:50",
      backupDepartureTime: "10:00",
      backupArrivalTime: "10:50",
    });

    const snapshotBefore = await getTripItinerary(owner.userId, trip.id);

    // 1. Viewer rejected (403)
    await expect(
      applyBackupTransitLeg(viewer.userId, trip.id, leg.id, {}),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // 2. Stale expectedTripVersion -> 409 Conflict AND transit leg MUST NOT be partially modified!
    await expect(
      applyBackupTransitLeg(editor.userId, trip.id, leg.id, {
        expectedDayVersion: snapshotBefore.trip.version + 99,
        shiftFollowing: true,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "CONFLICT" });

    const [legAfterConflict] = await db
      .select()
      .from(tripTransitLegs)
      .where(eq(tripTransitLegs.id, leg.id));
    expect(legAfterConflict?.plannedDepartureTime).toBe("09:00");
    expect(legAfterConflict?.plannedArrivalTime).toBe("09:50");
    expect(legAfterConflict?.backupDepartureTime).toBe("10:00");
    expect(legAfterConflict?.backupArrivalTime).toBe("10:50");

    // 3. Valid HTTP POST applies backup atomically (+60 min):
    // - leg switches to 10:00 -> 10:50 and clears backup*
    // - itemB: 10:00-11:00 -> 11:00-12:00 (overlaps locked itemC 11:15-12:15)
    // - itemC: skipped locked (11:15-12:15)
    // - itemD: 23:15-23:45 -> 23:59-23:59 (cappedAtEndOfDay = true)
    const { POST: applyBackupRoute } = await import(
      "@/app/api/trips/[tripId]/transit-legs/[legId]/apply-backup/route"
    );
    activeHeaders = editor.headers;
    const okRes = await applyBackupRoute(
      new Request(
        `http://localhost/api/trips/${trip.id}/transit-legs/${leg.id}/apply-backup`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            expectedDayVersion: snapshotBefore.trip.version,
            expectedVersions: {
              [itemA.id]: itemA.version,
              [itemB.id]: itemB.version,
              [itemC.id]: itemC.version,
              [itemD.id]: itemD.version,
            },
            shiftFollowing: true,
          }),
        },
      ),
      { params: Promise.resolve({ tripId: trip.id, legId: leg.id }) },
    );

    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      ok: boolean;
      data: {
        leg: {
          plannedDepartureTime: string | null;
          plannedArrivalTime: string | null;
          backupDepartureTime: string | null;
          backupArrivalTime: string | null;
        };
        deltaMinutes: number;
        shifted: boolean;
        items: Array<{
          id: string;
          startTime: string | null;
          endTime: string | null;
        }>;
        skippedLockedIds: string[];
        cappedItemIds: string[];
        cappedAtEndOfDay: boolean;
        overlaps: Array<{ message: string }>;
      };
    };

    expect(okJson.ok).toBe(true);
    expect(okJson.data.deltaMinutes).toBe(60);
    expect(okJson.data.shifted).toBe(true);
    expect(okJson.data.leg.plannedDepartureTime).toBe("10:00");
    expect(okJson.data.leg.plannedArrivalTime).toBe("10:50");
    expect(okJson.data.leg.backupDepartureTime).toBeNull();
    expect(okJson.data.leg.backupArrivalTime).toBeNull();
    expect(okJson.data.skippedLockedIds).toEqual([itemC.id]);
    expect(okJson.data.cappedItemIds).toEqual([itemD.id]);
    expect(okJson.data.cappedAtEndOfDay).toBe(true);
    expect(okJson.data.overlaps.length).toBeGreaterThan(0);

    const itemMap = new Map(okJson.data.items.map((it) => [it.id, it]));
    expect(itemMap.get(itemB.id)?.startTime).toBe("11:00");
    expect(itemMap.get(itemB.id)?.endTime).toBe("12:00");
    expect(itemMap.get(itemC.id)?.startTime).toBe("11:15");
    expect(itemMap.get(itemC.id)?.endTime).toBe("12:15");
    expect(itemMap.get(itemD.id)?.startTime).toBe("23:59");
    expect(itemMap.get(itemD.id)?.endTime).toBe("23:59");

    // Activity log recorded
    const logs = await db
      .select()
      .from(tripActivityLogs)
      .where(eq(tripActivityLogs.tripId, trip.id));
    expect(
      logs.some((log) => log.actionType === "transit_leg.backup_applied"),
    ).toBe(true);

    // Calling again with cleared backup returns 400
    await expect(
      applyBackupTransitLeg(editor.userId, trip.id, leg.id, {}),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    // Archived trip returns 403
    await setTripArchived(owner.userId, trip.id, true);
    await expect(
      applyBackupTransitLeg(owner.userId, trip.id, leg.id, {}),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
  });
});
