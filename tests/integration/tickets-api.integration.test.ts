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

describe("Tickets Vault API routes (integration)", () => {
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
    const email = `ticket-api-${createId()}@example.com`;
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

  it("enforces 401, 404 (non-member, cross-trip, other private ticket), 403 (viewer & non-creator privacy flip), 400 (unsafe URL), and full CRUD", async () => {
    const owner = await signUpTestUser("Ticket Owner");
    const editor = await signUpTestUser("Ticket Editor");
    const viewer = await signUpTestUser("Ticket Viewer");
    const outsider = await signUpTestUser("Ticket Outsider");

    const tripA = await createTrip(owner.userId, {
      title: "京都賞櫻票證",
      destination: "京都",
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    const tripB = await createTrip(outsider.userId, {
      title: "他人旅程",
      destination: "巴黎",
      startDate: "2026-04-01",
      endDate: "2026-04-03",
      timezone: "Europe/Paris",
      baseCurrency: "EUR",
    });
    createdTripIds.push(tripA.trip.id, tripB.trip.id);

    const db = getDb();
    await db.insert(tripMembers).values([
      { tripId: tripA.trip.id, userId: editor.userId, role: "editor" },
      { tripId: tripA.trip.id, userId: viewer.userId, role: "viewer" },
    ]);

    const { GET: getTickets, POST: postTicket } = await import(
      "@/app/api/trips/[tripId]/tickets/route"
    );
    const { PATCH: patchTicket, DELETE: deleteTicket } = await import(
      "@/app/api/trips/[tripId]/tickets/[ticketId]/route"
    );

    // 1. Unauthenticated -> 401
    activeHeaders = new Headers();
    expect(
      (
        await getTickets(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await postTicket(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({}),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(401);

    // 2. Non-member -> 404
    activeHeaders = outsider.headers;
    expect(
      (
        await getTickets(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(404);

    // 3. Viewer write -> 403
    activeHeaders = viewer.headers;
    expect(
      (
        await postTicket(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              ticketType: "other",
              visibility: "shared",
              title: "Viewer 嘗試新增",
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(403);

    // 4. Unsafe voucherUrl -> 400
    activeHeaders = owner.headers;
    expect(
      (
        await postTicket(
          new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              ticketType: "attraction",
              visibility: "shared",
              title: "危險連結",
              voucherUrl: "javascript:alert(1)",
            }),
          }),
          { params: Promise.resolve({ tripId: tripA.trip.id }) },
        )
      ).status,
    ).toBe(400);

    // 5. Happy path create shared (owner) & private (editor)
    const ownerCreateRes = await postTicket(
      new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          ticketType: "train",
          visibility: "shared",
          title: "HARUKA 特急電子票",
          bookingReference: "JRW-4455",
          voucherUrl: "https://www.westjr.co.jp/global/tc/",
        }),
      }),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(ownerCreateRes.status).toBe(201);
    const ownerTicketJson = (await ownerCreateRes.json()) as {
      data: { ticket: { id: string } };
    };

    const editorPrivate = await createTicket(editor.userId, tripA.trip.id, {
      ticketType: "flight",
      visibility: "private",
      title: "編輯者私人回程機票",
      bookingReference: "PRIV-001",
    });

    // Viewer GET -> 200 with Cache-Control: no-store, sees ONLY shared ticket
    activeHeaders = viewer.headers;
    const viewerGetRes = await getTickets(
      new Request(`http://localhost:3000/api/trips/${tripA.trip.id}/tickets`),
      { params: Promise.resolve({ tripId: tripA.trip.id }) },
    );
    expect(viewerGetRes.status).toBe(200);
    expect(viewerGetRes.headers.get("cache-control")).toBe("no-store");
    const viewerGetJson = (await viewerGetRes.json()) as {
      data: { tickets: Array<{ id: string }> };
    };
    expect(viewerGetJson.data.tickets.map((t) => t.id)).toEqual([
      ownerTicketJson.data.ticket.id,
    ]);

    // Owner trying to PATCH editor's private ticket -> 404
    activeHeaders = owner.headers;
    expect(
      (
        await patchTicket(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/tickets/${editorPrivate.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                ticketType: "flight",
                visibility: "shared",
                title: "偷改私人票證",
              }),
            },
          ),
          {
            params: Promise.resolve({
              tripId: tripA.trip.id,
              ticketId: editorPrivate.id,
            }),
          },
        )
      ).status,
    ).toBe(404);

    // Editor trying to make owner's shared ticket private -> 403
    activeHeaders = editor.headers;
    expect(
      (
        await patchTicket(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/tickets/${ownerTicketJson.data.ticket.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                ticketType: "train",
                visibility: "private",
                title: "轉成私人",
              }),
            },
          ),
          {
            params: Promise.resolve({
              tripId: tripA.trip.id,
              ticketId: ownerTicketJson.data.ticket.id,
            }),
          },
        )
      ).status,
    ).toBe(403);

    // Cross-trip DELETE -> 404
    activeHeaders = owner.headers;
    expect(
      (
        await deleteTicket(
          new Request(
            `http://localhost:3000/api/trips/${tripB.trip.id}/tickets/${ownerTicketJson.data.ticket.id}`,
            { method: "DELETE" },
          ),
          {
            params: Promise.resolve({
              tripId: tripB.trip.id,
              ticketId: ownerTicketJson.data.ticket.id,
            }),
          },
        )
      ).status,
    ).toBe(404);

    // Owner DELETE shared ticket -> 200
    expect(
      (
        await deleteTicket(
          new Request(
            `http://localhost:3000/api/trips/${tripA.trip.id}/tickets/${ownerTicketJson.data.ticket.id}`,
            { method: "DELETE" },
          ),
          {
            params: Promise.resolve({
              tripId: tripA.trip.id,
              ticketId: ownerTicketJson.data.ticket.id,
            }),
          },
        )
      ).status,
    ).toBe(200);
  });
});
