import { createId } from "@paralleldrive/cuid2";
import { and, eq, inArray } from "drizzle-orm";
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
import {
  itineraryItems,
  tripInvitations,
  tripMembers,
  trips,
  user,
} from "@/db/schema";
import { hashInviteToken } from "@/lib/invite-token";
import {
  acceptTripInvitation,
  createTripInvitation,
  getInvitationPreview,
  listTripInvitations,
  listTripMembers,
  removeTripMember,
  revokeTripInvitation,
  updateTripMemberRole,
} from "@/services/collaboration";
import { AppError } from "@/services/errors";
import { createTrip } from "@/services/trips";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("collaboration service & anti-replay/RBAC invariants (integration)", () => {
  const createdTripIds: string[] = [];
  const createdUserIds: string[] = [];

  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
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

  async function seedUser(name = "測試旅人") {
    const db = getDb();
    const [created] = await db
      .insert(user)
      .values({
        name,
        email: `collab-svc-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    if (!created) {
      throw new Error("Failed to seed test user");
    }
    createdUserIds.push(created.id);
    return created;
  }

  async function seedTrip(ownerId: string, title = "京都賞楓團") {
    const { trip } = await createTrip(ownerId, {
      title,
      destination: "京都",
      startDate: "2026-11-15",
      endDate: "2026-11-19",
      timezone: "Asia/Tokyo",
      baseCurrency: "JPY",
    });
    createdTripIds.push(trip.id);
    return trip;
  }

  it("stores SHA-256 tokenHash, previews invitation, accepts once, blocks replay, and preserves token when existing member tries to accept", async () => {
    const db = getDb();
    const owner = await seedUser("主辦人");
    const friend = await seedUser("受邀旅伴");
    const thirdUser = await seedUser("搶連路人");
    const trip = await seedTrip(owner.id);

    const { invitation, rawToken } = await createTripInvitation(
      owner.id,
      trip.id,
      { role: "editor", expiresInDays: 7 },
    );

    expect(invitation.tokenHash).toBe(hashInviteToken(rawToken));
    expect(invitation.tokenHash).not.toBe(rawToken);
    expect(invitation.role).toBe("editor");

    const preview = await getInvitationPreview(rawToken, friend.id);
    expect(preview.status).toBe("active");
    expect(preview.trip.id).toBe(trip.id);
    expect(preview.alreadyMember).toBe(false);

    // Owner (already a member) trying to accept should NOT consume token
    await expect(
      acceptTripInvitation(owner.id, rawToken),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    // Friend accepts cleanly
    const accepted = await acceptTripInvitation(friend.id, rawToken);
    expect(accepted.tripId).toBe(trip.id);
    expect(accepted.role).toBe("editor");

    const [memberRow] = await db
      .select()
      .from(tripMembers)
      .where(
        and(eq(tripMembers.tripId, trip.id), eq(tripMembers.userId, friend.id)),
      );
    expect(memberRow?.role).toBe("editor");

    // Anti-replay: third user cannot reuse the same single-use invite token
    await expect(
      acceptTripInvitation(thirdUser.id, rawToken),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    const replayPreview = await getInvitationPreview(rawToken, thirdUser.id);
    expect(replayPreview.status).toBe("accepted");
  });

  it("blocks expired and revoked invitations and enforces cross-trip invitation isolation", async () => {
    const db = getDb();
    const owner = await seedUser("主辦人");
    const friend = await seedUser("旅伴");
    const tripA = await seedTrip(owner.id, "旅程 A");
    const tripB = await seedTrip(owner.id, "旅程 B");

    const { invitation: invToRevoke, rawToken: revokedRaw } =
      await createTripInvitation(owner.id, tripA.id, {
        role: "viewer",
        expiresInDays: 7,
      });

    // Cross-trip revoke from tripB -> NOT_FOUND
    await expect(
      revokeTripInvitation(owner.id, tripB.id, invToRevoke.id),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    // Revoke on tripA succeeds
    const revoked = await revokeTripInvitation(
      owner.id,
      tripA.id,
      invToRevoke.id,
    );
    expect(revoked.revokedAt).not.toBeNull();

    // Acceptance of revoked invite fails
    await expect(
      acceptTripInvitation(friend.id, revokedRaw),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    // Expired invite fails
    const { invitation: invToExpire, rawToken: expiredRaw } =
      await createTripInvitation(owner.id, tripA.id, {
        role: "editor",
        expiresInDays: 1,
      });

    const pastCreated = new Date(Date.now() - 48 * 60 * 60 * 1000);
    const pastExpires = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await db
      .update(tripInvitations)
      .set({ createdAt: pastCreated, expiresAt: pastExpires })
      .where(eq(tripInvitations.id, invToExpire.id));

    await expect(
      acceptTripInvitation(friend.id, expiredRaw),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);
  });

  it("enforces member RBAC, owner protection, cross-trip member isolation, and self-leave", async () => {
    const owner = await seedUser("主辦人");
    const editor = await seedUser("編輯者");
    const viewer = await seedUser("檢視者");
    const outsider = await seedUser("路人");
    const tripA = await seedTrip(owner.id, "旅程 A");
    const tripB = await seedTrip(owner.id, "旅程 B");

    const { rawToken: editorToken } = await createTripInvitation(
      owner.id,
      tripA.id,
      { role: "editor", expiresInDays: 7 },
    );
    await acceptTripInvitation(editor.id, editorToken);

    const { rawToken: viewerToken } = await createTripInvitation(
      owner.id,
      tripA.id,
      { role: "viewer", expiresInDays: 7 },
    );
    await acceptTripInvitation(viewer.id, viewerToken);

    const members = await listTripMembers(owner.id, tripA.id);
    expect(members).toHaveLength(3);

    const ownerMember = members.find((m) => m.userId === owner.id)!;
    const editorMember = members.find((m) => m.userId === editor.id)!;
    const viewerMember = members.find((m) => m.userId === viewer.id)!;

    // Non-member -> NOT_FOUND
    await expect(listTripMembers(outsider.id, tripA.id)).rejects.toMatchObject({
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    // Editor/Viewer cannot manage invitations or update other members -> FORBIDDEN
    await expect(
      listTripInvitations(editor.id, tripA.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    await expect(
      createTripInvitation(editor.id, tripA.id, { role: "viewer" }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    await expect(
      updateTripMemberRole(editor.id, tripA.id, viewerMember.id, {
        role: "editor",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    await expect(
      removeTripMember(viewer.id, tripA.id, editorMember.id),
    ).rejects.toMatchObject({ code: "FORBIDDEN" } satisfies Partial<AppError>);

    // Cross-trip member operation -> NOT_FOUND
    await expect(
      updateTripMemberRole(owner.id, tripB.id, viewerMember.id, {
        role: "editor",
      }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" } satisfies Partial<AppError>);

    // Owner cannot be demoted or removed -> VALIDATION_ERROR
    await expect(
      updateTripMemberRole(owner.id, tripA.id, ownerMember.id, {
        role: "editor",
      }),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    await expect(
      removeTripMember(owner.id, tripA.id, ownerMember.id),
    ).rejects.toMatchObject({
      code: "VALIDATION_ERROR",
    } satisfies Partial<AppError>);

    // Owner updates viewer -> editor
    const promoted = await updateTripMemberRole(
      owner.id,
      tripA.id,
      viewerMember.id,
      { role: "editor" },
    );
    expect(promoted.role).toBe("editor");

    // Non-owner can self-leave
    const left = await removeTripMember(
      viewer.id,
      tripA.id,
      viewerMember.id,
    );
    expect(left.selfRemoved).toBe(true);

    // Owner removes editor
    const kicked = await removeTripMember(
      owner.id,
      tripA.id,
      editorMember.id,
    );
    expect(kicked.selfRemoved).toBe(false);

    const finalMembers = await listTripMembers(owner.id, tripA.id);
    expect(finalMembers.map((m) => m.userId)).toEqual([owner.id]);
  });

  it("rolls back invite acceptance without orphan trip_members or consumed invitation on transaction failure", async () => {
    const db = getDb();
    const owner = await seedUser("主辦人");
    const friend = await seedUser("旅伴");
    const trip = await seedTrip(owner.id, "回滾測試旅程");

    const { invitation, rawToken } = await createTripInvitation(
      owner.id,
      trip.id,
      { role: "editor", expiresInDays: 7 },
    );

    const originalTransaction = db.transaction.bind(db);
    vi.spyOn(db, "transaction").mockImplementationOnce((async (
      callback: Parameters<typeof db.transaction>[0],
    ) => {
      return originalTransaction(async (tx) => {
        await callback(tx);
        throw new Error("Simulated post-accept DB failure");
      });
    }) as typeof db.transaction);

    await expect(acceptTripInvitation(friend.id, rawToken)).rejects.toThrow(
      /Simulated post-accept DB failure/,
    );

    const [invAfter] = await db
      .select()
      .from(tripInvitations)
      .where(eq(tripInvitations.id, invitation.id));
    expect(invAfter?.acceptedAt).toBeNull();
    expect(invAfter?.acceptedByUserId).toBeNull();

    const membersAfter = await db
      .select()
      .from(tripMembers)
      .where(
        and(eq(tripMembers.tripId, trip.id), eq(tripMembers.userId, friend.id)),
      );
    expect(membersAfter).toHaveLength(0);
  });
});
