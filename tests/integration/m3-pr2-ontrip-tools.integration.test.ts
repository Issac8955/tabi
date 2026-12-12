import { createId } from "@paralleldrive/cuid2";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { getDb } from "@/db";
import { tripActivityLogs, tripMembers } from "@/db/schema";
import { auth } from "@/lib/auth";
import { exportTripJsonBackup } from "@/services/export";
import {
  createItineraryItem,
  getTripItinerary,
  shiftTripDaySchedule,
  updateItineraryItemOnTripOps,
} from "@/services/itinerary";
import {
  createItineraryNote,
  deleteItineraryNote,
  getItineraryNote,
  listItemItineraryNotes,
  listTripVisibleItineraryNotes,
  updateItineraryNote,
} from "@/services/itinerary-notes";
import {
  createOrRotateTripPublicShare,
  getPublicSharedTripByToken,
} from "@/services/public-share";
import {
  cloneTripFromBlueprint,
  createTrip,
  setTripArchived,
  updateTripTimezone,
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
  const email = `m3pr2-${createId()}@example.com`;
  const password = "TabiM3Pr2TestPassword123!";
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

describe("M3 PR #2: On-Trip Ops Upgrade & Field Tools (integration)", () => {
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

  it("validates trip timezone updates with IANA checks and enforces role/archive/IDOR guards", async () => {
    const db = getDb();
    const owner = await signUpApiUser("TZ Owner");
    const viewer = await signUpApiUser("TZ Viewer");
    const outsider = await signUpApiUser("TZ Outsider");

    const { trip } = await createTrip(owner.userId, {
      title: "首爾快閃",
      destination: "Seoul",
      startDate: "2026-08-01",
      endDate: "2026-08-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "KRW",
    });

    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: viewer.userId,
      role: "viewer",
    });

    // Valid IANA update via service
    const updated = await updateTripTimezone(owner.userId, trip.id, {
      timezone: "Asia/Seoul",
      expectedTripVersion: trip.version,
    });
    expect(updated.timezone).toBe("Asia/Seoul");

    // Valid IANA update via PATCH /api/trips/[tripId]
    const { PATCH: patchTripRoute } = await import(
      "@/app/api/trips/[tripId]/route"
    );
    activeHeaders = owner.headers;
    const httpOk = await patchTripRoute(
      new Request(`http://localhost/api/trips/${trip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: "Asia/Taipei" }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(httpOk.status).toBe(200);
    const okJson = (await httpOk.json()) as {
      ok: boolean;
      data: { trip: { timezone: string } };
    };
    expect(okJson.data.trip.timezone).toBe("Asia/Taipei");

    // Invalid IANA returns 400
    await expect(
      updateTripTimezone(owner.userId, trip.id, {
        timezone: "Invalid/Not_A_Zone",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "VALIDATION_ERROR" });

    const httpBad = await patchTripRoute(
      new Request(`http://localhost/api/trips/${trip.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timezone: "Invalid/Zone" }),
      }),
      { params: Promise.resolve({ tripId: trip.id }) },
    );
    expect(httpBad.status).toBe(400);

    // Viewer gets 403 FORBIDDEN
    await expect(
      updateTripTimezone(viewer.userId, trip.id, { timezone: "Asia/Seoul" }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Outsider gets 404 NOT_FOUND
    await expect(
      updateTripTimezone(outsider.userId, trip.id, { timezone: "Asia/Seoul" }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Archived trip rejects timezone writes with 403
    await setTripArchived(owner.userId, trip.id, true);
    await expect(
      updateTripTimezone(owner.userId, trip.id, { timezone: "Asia/Seoul" }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
  });

  it("toggles arrivedAt and isTimeLocked with optimistic lock 409, activity log, and guards", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Ops Owner");
    const editor = await signUpApiUser("Ops Editor");
    const viewer = await signUpApiUser("Ops Viewer");
    const outsider = await signUpApiUser("Ops Outsider");

    const { trip, days } = await createTrip(owner.userId, {
      title: "東京打卡測試",
      destination: "Tokyo",
      startDate: "2026-08-05",
      endDate: "2026-08-06",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    const item = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "淺草寺",
      startTime: "09:00",
      endTime: "10:00",
    });

    // Editor arrives & locks via PATCH /api/trips/[tripId]/items/[itemId]
    const { PATCH: patchItemRoute } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/route"
    );
    activeHeaders = editor.headers;
    const opsRes = await patchItemRoute(
      new Request(`http://localhost/api/trips/${trip.id}/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          arrived: true,
          isTimeLocked: true,
          expectedVersion: item.version,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, itemId: item.id }) },
    );
    expect(opsRes.status).toBe(200);
    const opsJson = (await opsRes.json()) as {
      data: {
        item: { version: number; isTimeLocked: boolean; arrivedAt: string | null };
      };
    };
    expect(opsJson.data.item.isTimeLocked).toBe(true);
    expect(opsJson.data.item.arrivedAt).not.toBeNull();
    expect(opsJson.data.item.version).toBe(item.version + 1);

    // Activity log recorded
    const logs = await db
      .select()
      .from(tripActivityLogs)
      .where(eq(tripActivityLogs.tripId, trip.id));
    expect(
      logs.some((log) => log.actionType === "item.arrived_updated"),
    ).toBe(true);

    // Stale expectedVersion returns 409 CONFLICT
    const staleRes = await patchItemRoute(
      new Request(`http://localhost/api/trips/${trip.id}/items/${item.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          arrived: false,
          expectedVersion: item.version,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, itemId: item.id }) },
    );
    expect(staleRes.status).toBe(409);

    // Viewer -> 403, Outsider -> 404
    await expect(
      updateItineraryItemOnTripOps(viewer.userId, trip.id, item.id, {
        arrived: false,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
    await expect(
      updateItineraryItemOnTripOps(outsider.userId, trip.id, item.id, {
        arrived: false,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Archived -> 403
    await setTripArchived(owner.userId, trip.id, true);
    await expect(
      updateItineraryItemOnTripOps(owner.userId, trip.id, item.id, {
        isTimeLocked: false,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
  });

  it("enforces strict 404 Anti-IDOR on private itinerary notes and excludes private notes from share/backup/blueprint clone", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Notes Owner");
    const editor = await signUpApiUser("Notes Editor");
    const viewer = await signUpApiUser("Notes Viewer");

    const { trip, days } = await createTrip(owner.userId, {
      title: "筆記隔離旅程",
      destination: "Kyoto",
      startDate: "2026-09-01",
      endDate: "2026-09-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });

    await db.insert(tripMembers).values([
      { tripId: trip.id, userId: editor.userId, role: "editor" },
      { tripId: trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    const item = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: days[0]!.id,
      status: "scheduled",
      category: "food",
      title: "錦市場午餐",
    });

    const sharedNote = await createItineraryNote(owner.userId, trip.id, item.id, {
      visibility: "shared",
      content: "SHARED_NOTE_GROUP_MEET_AT_GATE",
    });
    const privateNote = await createItineraryNote(
      editor.userId,
      trip.id,
      item.id,
      {
        visibility: "private",
        content: "SECRET_PRIVATE_NOTE_DO_NOT_LEAK",
      },
    );

    // Owner and viewer only see the shared note; editor sees both
    const ownerList = await listTripVisibleItineraryNotes(owner.userId, trip.id);
    expect(ownerList.map((n) => n.id)).toEqual([sharedNote.id]);

    const viewerItemNotes = await listItemItineraryNotes(
      viewer.userId,
      trip.id,
      item.id,
    );
    expect(viewerItemNotes.map((n) => n.id)).toEqual([sharedNote.id]);

    const editorList = await listTripVisibleItineraryNotes(
      editor.userId,
      trip.id,
    );
    expect(editorList.map((n) => n.id)).toEqual([sharedNote.id, privateNote.id]);

    // Strict 404 Anti-IDOR when owner/viewer probes editor's private note
    await expect(
      getItineraryNote(owner.userId, trip.id, privateNote.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      updateItineraryNote(owner.userId, trip.id, privateNote.id, {
        content: "Hacked",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });
    await expect(
      deleteItineraryNote(owner.userId, trip.id, privateNote.id),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // HTTP route check: owner GET/PATCH/DELETE on editor's private note -> 404
    const {
      GET: getNoteRoute,
      PATCH: patchNoteRoute,
      DELETE: deleteNoteRoute,
    } = await import("@/app/api/trips/[tripId]/notes/[noteId]/route");
    activeHeaders = owner.headers;
    const getCrossRes = await getNoteRoute(
      new Request(`http://localhost/api/trips/${trip.id}/notes/${privateNote.id}`),
      { params: Promise.resolve({ tripId: trip.id, noteId: privateNote.id }) },
    );
    expect(getCrossRes.status).toBe(404);

    const patchCrossRes = await patchNoteRoute(
      new Request(`http://localhost/api/trips/${trip.id}/notes/${privateNote.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content: "Attempt" }),
      }),
      { params: Promise.resolve({ tripId: trip.id, noteId: privateNote.id }) },
    );
    expect(patchCrossRes.status).toBe(404);

    const deleteCrossRes = await deleteNoteRoute(
      new Request(`http://localhost/api/trips/${trip.id}/notes/${privateNote.id}`, {
        method: "DELETE",
      }),
      { params: Promise.resolve({ tripId: trip.id, noteId: privateNote.id }) },
    );
    expect(deleteCrossRes.status).toBe(404);

    // Editor can update their own private note
    const updatedPrivate = await updateItineraryNote(
      editor.userId,
      trip.id,
      privateNote.id,
      { content: "SECRET_PRIVATE_NOTE_UPDATED" },
    );
    expect(updatedPrivate.content).toBe("SECRET_PRIVATE_NOTE_UPDATED");

    // Hard Isolation: Public Share, JSON Backup Export, and Blueprint Clone MUST zero-leak private notes
    const shareRes = await createOrRotateTripPublicShare(owner.userId, trip.id);
    const publicShare = await getPublicSharedTripByToken(shareRes.rawToken);
    expect(JSON.stringify(publicShare)).not.toContain(
      "SECRET_PRIVATE_NOTE_UPDATED",
    );

    const backup = await exportTripJsonBackup(owner.userId, trip.id);
    expect(JSON.stringify(backup)).not.toContain("SECRET_PRIVATE_NOTE_UPDATED");

    const cloned = await cloneTripFromBlueprint(owner.userId, trip.id, {
      startDate: "2026-11-01",
      title: "Kyoto Clone",
      includePins: true,
      includeBudgetStructure: true,
      includeSharedPacking: true,
    });
    const clonedNotes = await listTripVisibleItineraryNotes(
      owner.userId,
      cloned.trip.id,
    );
    expect(clonedNotes).toEqual([]);
    expect(JSON.stringify(cloned)).not.toContain("SECRET_PRIVATE_NOTE_UPDATED");

    // Viewer cannot create notes (403)
    await expect(
      createItineraryNote(viewer.userId, trip.id, item.id, {
        visibility: "shared",
        content: "Viewer blocked",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    // Archived trip blocks writes (403) while still allowing reads (allowArchived: true)
    await setTripArchived(owner.userId, trip.id, true);
    expect(
      await listTripVisibleItineraryNotes(editor.userId, trip.id),
    ).toHaveLength(2);
    await expect(
      createItineraryNote(editor.userId, trip.id, item.id, {
        visibility: "shared",
        content: "Archived write",
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
    await expect(
      deleteItineraryNote(editor.userId, trip.id, privateNote.id),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });
  });

  it("executes ripple schedule shift transactionally, skipping locked items, detecting overlaps, capping at 23:59, and rejecting stale concurrency with 409", async () => {
    const db = getDb();
    const owner = await signUpApiUser("Shift Owner");
    const editor = await signUpApiUser("Shift Editor");
    const viewer = await signUpApiUser("Shift Viewer");
    const outsider = await signUpApiUser("Shift Outsider");

    const { trip, days } = await createTrip(owner.userId, {
      title: "延誤順延整合測試",
      destination: "Osaka",
      startDate: "2026-10-10",
      endDate: "2026-10-11",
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
      title: "大阪城",
      startTime: "10:00",
      endTime: "11:00",
      isTimeLocked: false,
    });
    const itemB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: dayId,
      status: "scheduled",
      category: "food",
      title: "已預約懷石料理",
      startTime: "11:15",
      endTime: "12:15",
      isTimeLocked: true,
    });
    const itemC = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: dayId,
      status: "scheduled",
      category: "attraction",
      title: "梅田空中庭園",
      startTime: "23:15",
      endTime: "23:45",
      isTimeLocked: false,
    });

    const latestBeforeShift = await getTripItinerary(owner.userId, trip.id);
    const staleTripVersion = latestBeforeShift.trip.version;

    // Mismatched trip version (positive integer != current) -> 409 Conflict
    await expect(
      shiftTripDaySchedule(editor.userId, trip.id, dayId, {
        startItemId: itemA.id,
        deltaMinutes: 60,
        expectedTripVersion: staleTripVersion + 99,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "CONFLICT" });

    // Viewer -> 403, Outsider -> 404
    await expect(
      shiftTripDaySchedule(viewer.userId, trip.id, dayId, {
        startItemId: itemA.id,
        deltaMinutes: 30,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "FORBIDDEN" });

    await expect(
      shiftTripDaySchedule(outsider.userId, trip.id, dayId, {
        startItemId: itemA.id,
        deltaMinutes: 30,
      }),
    ).rejects.toMatchObject({ name: "AppError", code: "NOT_FOUND" });

    // Valid HTTP POST shift (+60 min):
    // - itemA: 10:00-11:00 -> 11:00-12:00 (overlaps locked itemB 11:15-12:15)
    // - itemB: skipped locked (11:15-12:15 unchanged)
    // - itemC: 23:15-23:45 -> 23:59-23:59 (cappedAtEndOfDay = true)
    const { POST: shiftRoute } = await import(
      "@/app/api/trips/[tripId]/days/[dayId]/shift/route"
    );
    activeHeaders = editor.headers;
    const shiftRes = await shiftRoute(
      new Request(`http://localhost/api/trips/${trip.id}/days/${dayId}/shift`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startItemId: itemA.id,
          deltaMinutes: 60,
          expectedTripVersion: staleTripVersion,
          expectedItemVersions: {
            [itemA.id]: itemA.version,
            [itemB.id]: itemB.version,
            [itemC.id]: itemC.version,
          },
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, dayId }) },
    );

    expect(shiftRes.status).toBe(200);
    const shiftJson = (await shiftRes.json()) as {
      ok: boolean;
      data: {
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

    expect(shiftJson.ok).toBe(true);
    expect(shiftJson.data.skippedLockedIds).toEqual([itemB.id]);
    expect(shiftJson.data.cappedItemIds).toEqual([itemC.id]);
    expect(shiftJson.data.cappedAtEndOfDay).toBe(true);
    expect(shiftJson.data.overlaps.length).toBeGreaterThan(0);

    const itemMap = new Map(shiftJson.data.items.map((it) => [it.id, it]));
    expect(itemMap.get(itemA.id)?.startTime).toBe("11:00");
    expect(itemMap.get(itemA.id)?.endTime).toBe("12:00");
    expect(itemMap.get(itemB.id)?.startTime).toBe("11:15");
    expect(itemMap.get(itemB.id)?.endTime).toBe("12:15");
    expect(itemMap.get(itemC.id)?.startTime).toBe("23:59");
    expect(itemMap.get(itemC.id)?.endTime).toBe("23:59");

    // Stale request with old item version must now return 409 CONFLICT
    const secondRes = await shiftRoute(
      new Request(`http://localhost/api/trips/${trip.id}/days/${dayId}/shift`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startItemId: itemA.id,
          deltaMinutes: 15,
          expectedTripVersion: staleTripVersion,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, dayId }) },
    );
    expect(secondRes.status).toBe(409);

    // Archived trip returns 403 FORBIDDEN
    await setTripArchived(owner.userId, trip.id, true);
    const archivedRes = await shiftRoute(
      new Request(`http://localhost/api/trips/${trip.id}/days/${dayId}/shift`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          startItemId: itemA.id,
          deltaMinutes: 15,
        }),
      }),
      { params: Promise.resolve({ tripId: trip.id, dayId }) },
    );
    expect(archivedRes.status).toBe(403);
  });
});
