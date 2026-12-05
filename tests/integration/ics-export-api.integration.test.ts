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
import { tripMembers, trips, user } from "@/db/schema";
import { auth } from "@/lib/auth";
import { createExpense } from "@/services/expenses";
import { createItineraryItem } from "@/services/itinerary";
import {
  createOrRotateTripPublicShare,
  revokeTripPublicShare,
} from "@/services/public-share";
import { createTicket } from "@/services/tickets";
import { createTrip } from "@/services/trips";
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

describe("ICS Calendar Export API routes (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    activeHeaders = new Headers();
    const db = getDb();

    if (createdTripIds.length > 0) {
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
    const email = `ics-api-${createId()}@example.com`;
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
      email,
      headers: new Headers({ cookie: extractCookieHeader(signUpRes) }),
    };
  }

  it("enforces 401/404 and minimal-disclosure RFC 5545 export for members and public shares", async () => {
    const owner = await signUpTestUser("ICS Owner");
    const viewer = await signUpTestUser("ICS Viewer");
    const outsider = await signUpTestUser("ICS Outsider");

    const trip = await createTrip(owner.userId, {
      title: "箱根溫泉\r\nInject",
      destination: "箱根",
      startDate: "2026-05-01",
      endDate: "2026-05-02",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values({
      tripId: trip.trip.id,
      userId: viewer.userId,
      role: "viewer",
    });

    const scheduled = await createItineraryItem(owner.userId, trip.trip.id, {
      tripDayId: trip.days[0]!.id,
      status: "scheduled",
      category: "attraction",
      title: "雕刻之森美術館",
      startTime: "10:00",
      endTime: "12:00",
      localAddress: "神奈川県足柄下郡箱根町二ノ平1121",
      notes: "PRIVATE_NOTES_MEMBER_ONLY",
    });

    await createItineraryItem(owner.userId, trip.trip.id, {
      tripDayId: null,
      status: "wishlist",
      category: "food",
      title: "WISHLIST_EXCLUDED_ITEM",
    });

    await createExpense(owner.userId, trip.trip.id, {
      title: "EXPENSE_EXCLUDED",
      category: "food",
      expenseDate: "2026-05-01",
      itineraryItemId: scheduled.id,
      paidByUserId: owner.userId,
      currency: "JPY",
      amountMinor: 2000,
      splitMode: "equal",
      splits: [{ userId: owner.userId }],
    });

    await createTicket(owner.userId, trip.trip.id, {
      ticketType: "train",
      visibility: "shared",
      title: "TICKET_EXCLUDED",
      bookingReference: "PNR_EXCLUDED",
    });

    const { GET: getMemberIcs } = await import(
      "@/app/api/trips/[tripId]/export/ics/route"
    );
    const { GET: getPublicIcs } = await import(
      "@/app/api/share/[token]/ics/route"
    );

    // 1. Unauthenticated member ICS -> 401; outsider -> 404
    activeHeaders = new Headers();
    expect(
      (
        await getMemberIcs(
          new Request(
            `http://localhost:3000/api/trips/${trip.trip.id}/export/ics`,
          ),
          { params: Promise.resolve({ tripId: trip.trip.id }) },
        )
      ).status,
    ).toBe(401);

    activeHeaders = outsider.headers;
    expect(
      (
        await getMemberIcs(
          new Request(
            `http://localhost:3000/api/trips/${trip.trip.id}/export/ics`,
          ),
          { params: Promise.resolve({ tripId: trip.trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 2. Viewer -> 200 valid ICS without wishlist/expenses/tickets/emails
    activeHeaders = viewer.headers;
    const memberRes = await getMemberIcs(
      new Request(
        `http://localhost:3000/api/trips/${trip.trip.id}/export/ics`,
      ),
      { params: Promise.resolve({ tripId: trip.trip.id }) },
    );
    expect(memberRes.status).toBe(200);
    expect(memberRes.headers.get("content-type")).toBe(
      "text/calendar; charset=utf-8",
    );
    expect(memberRes.headers.get("cache-control")).toBe("no-store");
    expect(memberRes.headers.get("content-disposition")).toMatch(
      /^attachment; filename="/,
    );
    expect(memberRes.headers.get("content-disposition")).not.toContain("\r");

    const memberBody = await memberRes.text();
    const memberUnfolded = memberBody.replace(/\r\n /g, "");
    expect(memberUnfolded).toContain("DTSTART;TZID=Asia/Tokyo:20260501T100000");
    expect(memberUnfolded).toContain("雕刻之森美術館");
    expect(memberUnfolded).toContain("PRIVATE_NOTES_MEMBER_ONLY");
    expect(memberUnfolded).not.toContain("WISHLIST_EXCLUDED_ITEM");
    expect(memberUnfolded).not.toContain("EXPENSE_EXCLUDED");
    expect(memberUnfolded).not.toContain("TICKET_EXCLUDED");
    expect(memberUnfolded).not.toContain("PNR_EXCLUDED");
    expect(memberUnfolded).not.toContain(owner.email);

    // 3. Public share ICS -> unauthenticated 200, respects custom startDate, strips notes & owner startDate
    const share = await createOrRotateTripPublicShare(
      owner.userId,
      trip.trip.id,
    );

    activeHeaders = new Headers();
    expect(
      (
        await getPublicIcs(
          new Request(
            `http://localhost:3000/api/share/${share.rawToken}/ics?startDate=2026-02-30`,
          ),
          { params: Promise.resolve({ token: share.rawToken }) },
        )
      ).status,
    ).toBe(400);

    const publicRes = await getPublicIcs(
      new Request(
        `http://localhost:3000/api/share/${share.rawToken}/ics?startDate=2026-12-01`,
      ),
      { params: Promise.resolve({ token: share.rawToken }) },
    );
    expect(publicRes.status).toBe(200);
    expect(publicRes.headers.get("referrer-policy")).toBe("no-referrer");
    expect(publicRes.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect(publicRes.headers.get("cache-control")).toBe("no-store");

    const publicUnfolded = (await publicRes.text()).replace(/\r\n /g, "");
    expect(publicUnfolded).toContain("DTSTART;TZID=Asia/Tokyo:20261201T100000");
    expect(publicUnfolded).toContain("雕刻之森美術館");
    expect(publicUnfolded).not.toContain("20260501");
    expect(publicUnfolded).not.toContain("PRIVATE_NOTES_MEMBER_ONLY");
    expect(publicUnfolded).not.toContain(trip.trip.id);
    expect(publicUnfolded).not.toContain(scheduled.id);
    expect(publicUnfolded).not.toContain(owner.email);

    // Revoked share -> 404
    await revokeTripPublicShare(owner.userId, trip.trip.id);
    expect(
      (
        await getPublicIcs(
          new Request(`http://localhost:3000/api/share/${share.rawToken}/ics`),
          { params: Promise.resolve({ token: share.rawToken }) },
        )
      ).status,
    ).toBe(404);
  });
});
