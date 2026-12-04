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
import { itineraryItems, trips, user } from "@/db/schema";
import { auth } from "@/lib/auth";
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

describe("Collaboration & Invitations API routes (integration)", () => {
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
    const email = `collab-api-${createId()}@example.com`;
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

  it("returns 401 on protected collaboration endpoints when unauthenticated", async () => {
    const { GET: getMembers } = await import(
      "@/app/api/trips/[tripId]/members/route"
    );
    const { PATCH: patchMember, DELETE: deleteMember } = await import(
      "@/app/api/trips/[tripId]/members/[memberId]/route"
    );
    const { GET: getInvites, POST: postInvite } = await import(
      "@/app/api/trips/[tripId]/invitations/route"
    );
    const { DELETE: deleteInvite } = await import(
      "@/app/api/trips/[tripId]/invitations/[invitationId]/route"
    );
    const { POST: acceptInvite } = await import(
      "@/app/api/invitations/[token]/accept/route"
    );

    activeHeaders = new Headers();
    const tripId = createId();
    const memberId = createId();
    const invitationId = createId();

    expect(
      (
        await getMembers(
          new Request(`http://localhost:3000/api/trips/${tripId}/members`),
          { params: Promise.resolve({ tripId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await patchMember(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/members/${memberId}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ role: "editor" }),
            },
          ),
          { params: Promise.resolve({ tripId, memberId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await deleteMember(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/members/${memberId}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId, memberId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await getInvites(
          new Request(`http://localhost:3000/api/trips/${tripId}/invitations`),
          { params: Promise.resolve({ tripId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await postInvite(
          new Request(`http://localhost:3000/api/trips/${tripId}/invitations`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ role: "editor" }),
          }),
          { params: Promise.resolve({ tripId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await deleteInvite(
          new Request(
            `http://localhost:3000/api/trips/${tripId}/invitations/${invitationId}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId, invitationId }) },
        )
      ).status,
    ).toBe(401);

    expect(
      (
        await acceptInvite(
          new Request("http://localhost:3000/api/invitations/some-token/accept", {
            method: "POST",
          }),
          { params: Promise.resolve({ token: "some-token" }) },
        )
      ).status,
    ).toBe(401);
  });

  it("completes full invite, preview, accept, anti-replay, RBAC, and cross-trip IDOR checks via HTTP routes", async () => {
    const { GET: getMembers } = await import(
      "@/app/api/trips/[tripId]/members/route"
    );
    const { PATCH: patchMember, DELETE: deleteMember } = await import(
      "@/app/api/trips/[tripId]/members/[memberId]/route"
    );
    const { GET: getInvites, POST: postInvite } = await import(
      "@/app/api/trips/[tripId]/invitations/route"
    );
    const { DELETE: deleteInvite } = await import(
      "@/app/api/trips/[tripId]/invitations/[invitationId]/route"
    );
    const { GET: previewInvite } = await import(
      "@/app/api/invitations/[token]/route"
    );
    const { POST: acceptInvite } = await import(
      "@/app/api/invitations/[token]/accept/route"
    );

    const owner = await signUpTestUser("主辦人");
    const friend = await signUpTestUser("旅伴");
    const outsider = await signUpTestUser("局外人");

    const { trip: tripA } = await createTrip(owner.userId, {
      title: "札幌雪祭",
      destination: "札幌",
      startDate: "2027-02-05",
      endDate: "2027-02-09",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripA.id);

    const { trip: tripB } = await createTrip(owner.userId, {
      title: "大阪食倒",
      destination: "大阪",
      startDate: "2027-03-01",
      endDate: "2027-03-03",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(tripB.id);

    // 1. Validation 400 on inviting owner or malformed JSON
    activeHeaders = owner.headers;
    expect(
      (
        await postInvite(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/invitations`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: "{bad",
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(400);

    expect(
      (
        await postInvite(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/invitations`,
            {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ role: "owner", expiresInDays: 7 }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(400);

    // 2. Owner creates invitation -> 201
    const createInvRes = await postInvite(
      new Request(`http://localhost:3000/api/trips/${tripA.id}/invitations`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ role: "viewer", expiresInDays: 7 }),
      }),
      { params: Promise.resolve({ tripId: tripA.id }) },
    );
    expect(createInvRes.status).toBe(201);
    const createInvBody = (await createInvRes.json()) as {
      ok: true;
      data: { invitation: { id: string }; rawToken: string };
    };
    const rawToken = createInvBody.data.rawToken;
    const invId = createInvBody.data.invitation.id;

    // Cross-trip revoke -> 404
    expect(
      (
        await deleteInvite(
          new Request(
            `http://localhost:3000/api/trips/${tripB.id}/invitations/${invId}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId: tripB.id, invitationId: invId }) },
        )
      ).status,
    ).toBe(404);

    // 3. Unknown invite token preview -> 404
    activeHeaders = new Headers();
    expect(
      (
        await previewInvite(
          new Request("http://localhost:3000/api/invitations/nonexistent_token_1234567890"),
          { params: Promise.resolve({ token: "nonexistent_token_1234567890" }) },
        )
      ).status,
    ).toBe(404);

    // Valid preview works while logged out
    const anonPreviewRes = await previewInvite(
      new Request(`http://localhost:3000/api/invitations/${rawToken}`),
      { params: Promise.resolve({ token: rawToken }) },
    );
    expect(anonPreviewRes.status).toBe(200);

    // 4. Friend accepts invitation -> 200
    activeHeaders = friend.headers;
    const acceptRes = await acceptInvite(
      new Request(`http://localhost:3000/api/invitations/${rawToken}/accept`, {
        method: "POST",
      }),
      { params: Promise.resolve({ token: rawToken }) },
    );
    expect(acceptRes.status).toBe(200);

    // Anti-replay: outsider tries to reuse same token -> 400
    activeHeaders = outsider.headers;
    expect(
      (
        await acceptInvite(
          new Request(`http://localhost:3000/api/invitations/${rawToken}/accept`, {
            method: "POST",
          }),
          { params: Promise.resolve({ token: rawToken }) },
        )
      ).status,
    ).toBe(400);

    // Outsider cannot read members -> 404
    expect(
      (
        await getMembers(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/members`),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(404);

    // 5. Friend (viewer) can list members (200), cannot list/create invites (403)
    activeHeaders = friend.headers;
    const membersRes = await getMembers(
      new Request(`http://localhost:3000/api/trips/${tripA.id}/members`),
      { params: Promise.resolve({ tripId: tripA.id }) },
    );
    expect(membersRes.status).toBe(200);
    const membersBody = (await membersRes.json()) as {
      ok: true;
      data: { members: Array<{ id: string; userId: string; role: string }> };
    };
    const friendMember = membersBody.data.members.find(
      (m) => m.userId === friend.userId,
    )!;

    expect(
      (
        await getInvites(
          new Request(`http://localhost:3000/api/trips/${tripA.id}/invitations`),
          { params: Promise.resolve({ tripId: tripA.id }) },
        )
      ).status,
    ).toBe(403);

    // 6. Owner promotes friend to editor -> 200, then friend leaves -> 200
    activeHeaders = owner.headers;
    expect(
      (
        await patchMember(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/members/${friendMember.id}`,
            {
              method: "PATCH",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ role: "editor" }),
            },
          ),
          { params: Promise.resolve({ tripId: tripA.id, memberId: friendMember.id }) },
        )
      ).status,
    ).toBe(200);

    activeHeaders = friend.headers;
    expect(
      (
        await deleteMember(
          new Request(
            `http://localhost:3000/api/trips/${tripA.id}/members/${friendMember.id}`,
            { method: "DELETE" },
          ),
          { params: Promise.resolve({ tripId: tripA.id, memberId: friendMember.id }) },
        )
      ).status,
    ).toBe(200);
  });
});
