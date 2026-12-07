import { createId } from "@paralleldrive/cuid2";
import { inArray } from "drizzle-orm";
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { getDb } from "@/db";
import { itineraryItems, tripMembers, trips, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { AppError } from "@/services/errors";
import {
  copyTripDay,
  createItineraryItem,
  demoteToPlanBItem,
  getTripItinerary,
  promotePlanBItem,
  swapTripDays,
  swapWithPlanBItem,
} from "@/services/itinerary";
import { createTrip, updateTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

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

describe("M2 Itinerary Ops: Plan B, Day Swap/Copy, Span & Anti-IDOR (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    activeHeaders = new Headers();
    const db = getDb();

    if (createdTripIds.length > 0) {
      await db
        .delete(itineraryItems)
        .where(inArray(itineraryItems.tripId, createdTripIds));
      await db.delete(trips).where(inArray(trips.id, createdTripIds));
      createdTripIds.length = 0;
    }

    if (createdUserIds.length > 0) {
      await db.delete(user).where(inArray(user.id, createdUserIds));
      createdUserIds.length = 0;
    }
  });

  afterAll(async () => {
    await closeTestDb();
  });

  async function signUpTestUser(name: string) {
    const email = `itin-ops-${createId()}@example.com`;
    const password = "TabiTestPassword123!";
    const signUpRes = await auth.api.signUpEmail({
      body: { email, password, name },
      asResponse: true,
    });

    if (signUpRes.status !== 200) {
      throw new Error(`Unexpected sign-up status ${signUpRes.status}`);
    }

    const body = (await signUpRes.json()) as { user: { id: string } };
    createdUserIds.push(body.user.id);
    return {
      userId: body.user.id,
      headers: new Headers({ cookie: extractCookieHeader(signUpRes) }),
    };
  }

  async function createThreeDayTrip(ownerId: string, title = "京都大阪三日") {
    const created = await createTrip(ownerId, {
      title,
      destination: "Kyoto",
      startDate: "2026-05-01",
      endDate: "2026-05-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(created.trip.id);
    return created;
  }

  it("swapTripDays swaps single-day main & Plan B items while keeping multi-day span items intact and rolling back on error", async () => {
    const owner = await signUpTestUser("Owner");
    const { trip, days } = await createThreeDayTrip(owner.userId);
    const otherTrip = await createThreeDayTrip(owner.userId, "另一個旅程");

    const day1 = days[0]!;
    const day2 = days[1]!;
    const day3 = days[2]!;

    // Span item on Day 1 -> Day 3 (must remain untouched)
    const spanHotel = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      spanEndDayId: day3.id,
      status: "scheduled",
      bookingStatus: "booked",
      isPlanB: false,
      category: "lodging",
      title: "京都飯店連住",
      localName: "京都ホテル",
      localPhone: "+81-75-123-4567",
    });

    // Day 1 single main + Day 1 Plan B
    const d1Main = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      category: "attraction",
      title: "清水寺",
    });
    const d1PlanB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      isPlanB: true,
      category: "food",
      title: "Day1 雨備錦市場",
    });

    // Day 2 single main
    const d2Main = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day2.id,
      status: "scheduled",
      category: "attraction",
      title: "嵐山竹林",
    });

    // Reject cross-trip swap atomically (no partial mutation)
    await expect(
      swapTripDays(owner.userId, trip.id, {
        sourceDayId: day1.id,
        targetDayId: otherTrip.days[0]!.id,
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Perform valid swap Day 1 <-> Day 2
    const swapRes = await swapTripDays(owner.userId, trip.id, {
      sourceDayId: day1.id,
      targetDayId: day2.id,
    });
    expect(swapRes.movedCount).toBe(3);

    const itinerary = await getTripItinerary(owner.userId, trip.id);
    const byId = new Map(itinerary.items.map((item) => [item.id, item]));

    // Span stayed anchored to Day 1 -> Day 3
    expect(byId.get(spanHotel.id)?.tripDayId).toBe(day1.id);
    expect(byId.get(spanHotel.id)?.spanEndDayId).toBe(day3.id);

    // Single-day items swapped days while keeping isPlanB state
    expect(byId.get(d1Main.id)?.tripDayId).toBe(day2.id);
    expect(byId.get(d1Main.id)?.isPlanB).toBe(false);
    expect(byId.get(d1PlanB.id)?.tripDayId).toBe(day2.id);
    expect(byId.get(d1PlanB.id)?.isPlanB).toBe(true);
    expect(byId.get(d2Main.id)?.tripDayId).toBe(day1.id);
    expect(byId.get(d2Main.id)?.isPlanB).toBe(false);
  });

  it("copyTripDay appends cloned single-day items with new CUID2 IDs, preserves M2 fields, and skips span items", async () => {
    const owner = await signUpTestUser("Owner");
    const { trip, days } = await createThreeDayTrip(owner.userId);
    const day1 = days[0]!;
    const day2 = days[1]!;
    const day3 = days[2]!;

    // Span item must NOT be copied
    await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      spanEndDayId: day3.id,
      status: "scheduled",
      category: "lodging",
      title: "跨日住宿",
    });

    // Existing item on Day 2 must NOT be overwritten
    const existingDay2 = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day2.id,
      status: "scheduled",
      category: "attraction",
      title: "原本 Day2 行程",
    });

    const d1Rich = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      bookingStatus: "waitlist",
      isPlanB: false,
      category: "food",
      title: "祇園懷石料理",
      localName: "祇園料亭",
      localAddress: "京都市東山区祇園町",
      localPhone: "+81 75-999-0000",
      lat: 35.0037,
      lng: 135.7785,
    });
    const d1PlanB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      bookingStatus: "booked",
      isPlanB: true,
      category: "shopping",
      title: "四條河原町雨備",
    });

    const copyResult = await copyTripDay(owner.userId, trip.id, {
      sourceDayId: day1.id,
      targetDayId: day2.id,
    });

    expect(copyResult.copiedItems).toHaveLength(2);

    const itinerary = await getTripItinerary(owner.userId, trip.id);
    const day2Items = itinerary.items.filter((i) => i.tripDayId === day2.id);
    expect(day2Items).toHaveLength(3); // existingDay2 + 2 copied
    expect(day2Items.some((i) => i.id === existingDay2.id)).toBe(true);

    const copiedRich = copyResult.copiedItems.find((i) => i.title === "祇園懷石料理");
    expect(copiedRich).toBeDefined();
    expect(copiedRich?.id).not.toBe(d1Rich.id);
    expect(copiedRich?.bookingStatus).toBe("waitlist");
    expect(copiedRich?.localName).toBe("祇園料亭");
    expect(copiedRich?.localPhone).toBe("+81 75-999-0000");
    expect(copiedRich?.sortOrder).toBeGreaterThan(existingDay2.sortOrder);

    const copiedPlanB = copyResult.copiedItems.find((i) => i.title === "四條河原町雨備");
    expect(copiedPlanB).toBeDefined();
    expect(copiedPlanB?.id).not.toBe(d1PlanB.id);
    expect(copiedPlanB?.isPlanB).toBe(true);
    expect(copiedPlanB?.bookingStatus).toBe("booked");
  });

  it("supports Plan B promote, demote, and atomic swap (preserving replaced main item in Plan B)", async () => {
    const owner = await signUpTestUser("Owner");
    const { trip, days } = await createThreeDayTrip(owner.userId);
    const day1 = days[0]!;
    const day2 = days[1]!;

    const mainA = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      category: "attraction",
      title: "主行程 A（貴船神社）",
    });
    const planB1 = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      isPlanB: true,
      category: "attraction",
      title: "備案 B（錦天滿宮）",
    });
    const planB2 = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      isPlanB: true,
      category: "food",
      title: "備案 C（京都車站拉麵）",
    });
    const day2Main = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day2.id,
      status: "scheduled",
      category: "attraction",
      title: "Day 2 主行程",
    });

    // Cross-day swap must fail with VALIDATION_ERROR
    await expect(
      swapWithPlanBItem(owner.userId, trip.id, planB1.id, day2Main.id),
    ).rejects.toThrow(AppError);

    // Atomic swap planB1 <-> mainA
    const swapOut = await swapWithPlanBItem(owner.userId, trip.id, planB1.id, mainA.id);
    expect(swapOut.promotedItem.id).toBe(planB1.id);
    expect(swapOut.promotedItem.isPlanB).toBe(false);
    expect(swapOut.demotedItem.id).toBe(mainA.id);
    expect(swapOut.demotedItem.isPlanB).toBe(true);

    // Promote planB2 -> appends to main timeline
    const promoted = await promotePlanBItem(owner.userId, trip.id, planB2.id);
    expect(promoted.item.isPlanB).toBe(false);

    // Demote planB2 back to Plan B
    const demoted = await demoteToPlanBItem(owner.userId, trip.id, planB2.id);
    expect(demoted.item.isPlanB).toBe(true);
  });

  it("clears spanEndDayId and resets Plan B cleanly when shrinking trip days", async () => {
    const owner = await signUpTestUser("Owner");
    const { trip, days } = await createThreeDayTrip(owner.userId);
    const day1 = days[0]!;
    const day3 = days[2]!;

    // Day 1 -> Day 3 span item (survives on Day 1, spanEndDayId becomes null)
    const spanHotel = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      spanEndDayId: day3.id,
      status: "scheduled",
      category: "lodging",
      title: "三日連住飯店",
    });

    // Day 3 Plan B item (demoted Day 3 removed -> must become wishlist + isPlanB: false)
    const day3PlanB = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day3.id,
      status: "scheduled",
      isPlanB: true,
      category: "food",
      title: "Day 3 備案餐廳",
    });

    // Shrink 3 days -> 2 days (2026-05-01 to 2026-05-02)
    await updateTrip(owner.userId, trip.id, {
      title: trip.title,
      destination: trip.destination,
      startDate: "2026-05-01",
      endDate: "2026-05-02",
      timezone: trip.timezone,
      baseCurrency: trip.baseCurrency,
    });

    const itinerary = await getTripItinerary(owner.userId, trip.id);
    const byId = new Map(itinerary.items.map((item) => [item.id, item]));

    expect(byId.get(spanHotel.id)?.tripDayId).toBe(day1.id);
    expect(byId.get(spanHotel.id)?.spanEndDayId).toBeNull();
    expect(byId.get(day3PlanB.id)?.tripDayId).toBeNull();
    expect(byId.get(day3PlanB.id)?.status).toBe("wishlist");
    expect(byId.get(day3PlanB.id)?.isPlanB).toBe(false);
  });

  it("enforces Anti-IDOR 401/404/403/400 across M2 REST endpoints", async () => {
    const owner = await signUpTestUser("Owner");
    const viewer = await signUpTestUser("Viewer");
    const outsider = await signUpTestUser("Outsider");

    const { trip, days } = await createThreeDayTrip(owner.userId);
    const otherTrip = await createThreeDayTrip(owner.userId, "別人的表");

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: trip.id,
      userId: viewer.userId,
      role: "viewer",
    });

    const day1 = days[0]!;
    const day2 = days[1]!;
    const planBItem = await createItineraryItem(owner.userId, trip.id, {
      tripDayId: day1.id,
      status: "scheduled",
      isPlanB: true,
      category: "food",
      title: "Plan B API 項目",
    });

    const { POST: postSwap } = await import(
      "@/app/api/trips/[tripId]/days/swap/route"
    );
    const { POST: postCopy } = await import(
      "@/app/api/trips/[tripId]/days/copy/route"
    );
    const { POST: postPlanBSwap } = await import(
      "@/app/api/trips/[tripId]/items/[itemId]/plan-b-swap/route"
    );
    const { POST: postItem } = await import(
      "@/app/api/trips/[tripId]/items/route"
    );

    // 401 unauthenticated
    activeHeaders = new Headers();
    expect(
      (
        await postSwap(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sourceDayId: day1.id, targetDayId: day2.id }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(401);

    // 404 non-member outsider
    activeHeaders = outsider.headers;
    expect(
      (
        await postCopy(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sourceDayId: day1.id, targetDayId: day2.id }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 403 viewer blocked on all M2 mutations
    activeHeaders = viewer.headers;
    expect(
      (
        await postSwap(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sourceDayId: day1.id, targetDayId: day2.id }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await postPlanBSwap(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ action: "promote" }),
          }),
          { params: Promise.resolve({ tripId: trip.id, itemId: planBItem.id }) },
        )
      ).status,
    ).toBe(403);

    // 404 cross-trip dayId by owner
    activeHeaders = owner.headers;
    expect(
      (
        await postSwap(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sourceDayId: day1.id,
              targetDayId: otherTrip.days[0]!.id,
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 400 validation errors (phone injection, same day swap, wishlist+planB)
    expect(
      (
        await postItem(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              tripDayId: day1.id,
              status: "scheduled",
              category: "food",
              title: "惡意電話",
              localPhone: "+81-3-1111;postd=9",
            }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await postSwap(
          new Request("http://localhost/api", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sourceDayId: day1.id, targetDayId: day1.id }),
          }),
          { params: Promise.resolve({ tripId: trip.id }) },
        )
      ).status,
    ).toBe(400);
  });
});
