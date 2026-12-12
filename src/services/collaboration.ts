import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import { getDb, type Database } from "@/db";
import {
  tripInvitations,
  tripMembers,
  trips,
  user,
  type TripRole,
} from "@/db/schema";
import {
  generateRawInviteToken,
  hashInviteToken,
  isValidRawInviteTokenFormat,
} from "@/lib/invite-token";
import {
  createInvitationSchema,
  updateMemberRoleSchema,
  type CreateInvitationInput,
  type InvitableRole,
  type UpdateMemberRoleInput,
} from "@/lib/validations/collaboration";
import { recordTripActivity } from "./activity-log";
import { AppError } from "./errors";
import { requireTripRole, TRIP_ARCHIVED_REASON } from "./permissions";

export type InvitationStatus = "active" | "accepted" | "revoked" | "expired";

export interface TripMemberSummary {
  id: string;
  tripId: string;
  userId: string;
  role: TripRole;
  createdAt: Date;
  userName: string;
  userEmail: string;
}

export interface TripInvitationSummary {
  id: string;
  tripId: string;
  role: InvitableRole;
  status: InvitationStatus;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
  createdAt: Date;
  invitedByName: string;
  acceptedByName: string | null;
}

export interface InvitationPreview {
  id: string;
  role: InvitableRole;
  status: InvitationStatus;
  expiresAt: Date;
  alreadyMember: boolean;
  inviterName: string;
  trip: {
    id: string;
    title: string;
    destination: string;
    startDate: string;
    endDate: string;
  };
}

type DbExecutor = Pick<Database, "select" | "insert" | "update" | "delete">;

const ROLE_SORT_PRIORITY: Record<TripRole, number> = {
  owner: 0,
  editor: 1,
  viewer: 2,
};

function computeInvitationStatus(
  row: {
    acceptedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
  },
  now = new Date(),
): InvitationStatus {
  if (row.revokedAt) {
    return "revoked";
  }
  if (row.acceptedAt) {
    return "accepted";
  }
  if (row.expiresAt.getTime() <= now.getTime()) {
    return "expired";
  }
  return "active";
}

async function touchTripUpdatedAt(tx: DbExecutor, tripId: string): Promise<void> {
  await tx
    .update(trips)
    .set({ updatedAt: new Date() })
    .where(eq(trips.id, tripId));
}

export async function listTripMembers(
  userId: string,
  tripId: string,
): Promise<TripMemberSummary[]> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });
  const db = getDb();

  const rows = await db
    .select({
      id: tripMembers.id,
      tripId: tripMembers.tripId,
      userId: tripMembers.userId,
      role: tripMembers.role,
      createdAt: tripMembers.createdAt,
      userName: user.name,
      userEmail: user.email,
    })
    .from(tripMembers)
    .innerJoin(user, eq(tripMembers.userId, user.id))
    .where(eq(tripMembers.tripId, tripId));

  rows.sort((a, b) => {
    const roleDiff = ROLE_SORT_PRIORITY[a.role] - ROLE_SORT_PRIORITY[b.role];
    if (roleDiff !== 0) {
      return roleDiff;
    }
    return a.createdAt.getTime() - b.createdAt.getTime();
  });

  return rows;
}

export async function updateTripMemberRole(
  userId: string,
  tripId: string,
  memberId: string,
  rawInput: UpdateMemberRoleInput,
): Promise<TripMemberSummary> {
  await requireTripRole(userId, tripId, ["owner"]);

  const parsed = updateMemberRoleSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "角色輸入無效",
    );
  }

  const db = getDb();

  return db.transaction(async (tx) => {
    const [target] = await tx
      .select({
        id: tripMembers.id,
        tripId: tripMembers.tripId,
        userId: tripMembers.userId,
        role: tripMembers.role,
        createdAt: tripMembers.createdAt,
        userName: user.name,
        userEmail: user.email,
      })
      .from(tripMembers)
      .innerJoin(user, eq(tripMembers.userId, user.id))
      .where(and(eq(tripMembers.id, memberId), eq(tripMembers.tripId, tripId)))
      .limit(1);

    if (!target) {
      throw new AppError("NOT_FOUND", "找不到指定的旅程成員");
    }

    if (target.role === "owner" || target.userId === userId) {
      throw new AppError("VALIDATION_ERROR", "不可變更旅程擁有者的角色");
    }

    const [updated] = await tx
      .update(tripMembers)
      .set({ role: parsed.data.role })
      .where(and(eq(tripMembers.id, memberId), eq(tripMembers.tripId, tripId)))
      .returning();

    if (!updated) {
      throw new AppError("NOT_FOUND", "找不到指定的旅程成員");
    }

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "member.role_updated",
      entityType: "member",
      entitySummary: `調整旅伴「${target.userName}」角色為 ${updated.role}`,
    });

    return {
      ...target,
      role: updated.role,
    };
  });
}

export async function removeTripMember(
  userId: string,
  tripId: string,
  memberId: string,
): Promise<{ removedMemberId: string; selfRemoved: boolean }> {
  const actor = await requireTripRole(userId, tripId, [
    "owner",
    "editor",
    "viewer",
  ]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(tripMembers)
      .where(and(eq(tripMembers.id, memberId), eq(tripMembers.tripId, tripId)))
      .limit(1);

    if (!target) {
      throw new AppError("NOT_FOUND", "找不到指定的旅程成員");
    }

    if (target.role === "owner") {
      throw new AppError("VALIDATION_ERROR", "不可移除旅程擁有者");
    }

    const isSelf = target.userId === userId;
    if (!isSelf && actor.role !== "owner") {
      throw new AppError("FORBIDDEN", "僅旅程擁有者可移除其他成員");
    }

    await tx
      .delete(tripMembers)
      .where(and(eq(tripMembers.id, memberId), eq(tripMembers.tripId, tripId)));

    await touchTripUpdatedAt(tx, tripId);
    await recordTripActivity(tx, {
      tripId,
      actorUserId: userId,
      actionType: "member.removed",
      entityType: "member",
      entitySummary: isSelf ? "旅伴主動退出旅程" : "移除一位旅程成員",
    });

    return {
      removedMemberId: memberId,
      selfRemoved: isSelf,
    };
  });
}

export async function listTripInvitations(
  userId: string,
  tripId: string,
): Promise<TripInvitationSummary[]> {
  await requireTripRole(userId, tripId, ["owner"], { allowArchived: true });
  const db = getDb();

  const rows = await db
    .select({
      id: tripInvitations.id,
      tripId: tripInvitations.tripId,
      role: tripInvitations.role,
      expiresAt: tripInvitations.expiresAt,
      acceptedAt: tripInvitations.acceptedAt,
      acceptedByUserId: tripInvitations.acceptedByUserId,
      revokedAt: tripInvitations.revokedAt,
      createdAt: tripInvitations.createdAt,
      invitedByName: user.name,
    })
    .from(tripInvitations)
    .innerJoin(user, eq(tripInvitations.invitedByUserId, user.id))
    .where(eq(tripInvitations.tripId, tripId))
    .orderBy(desc(tripInvitations.createdAt));

  const acceptedUserIds = Array.from(
    new Set(
      rows
        .map((row) => row.acceptedByUserId)
        .filter((id): id is string => Boolean(id)),
    ),
  );

  const acceptedNamesById = new Map<string, string>();
  if (acceptedUserIds.length > 0) {
    const acceptedUsers = await db
      .select({ id: user.id, name: user.name })
      .from(user)
      .where(inArray(user.id, acceptedUserIds));
    for (const u of acceptedUsers) {
      acceptedNamesById.set(u.id, u.name);
    }
  }

  const now = new Date();
  return rows.map((row) => ({
    id: row.id,
    tripId: row.tripId,
    role: row.role === "editor" ? "editor" : "viewer",
    status: computeInvitationStatus(row, now),
    expiresAt: row.expiresAt,
    acceptedAt: row.acceptedAt,
    revokedAt: row.revokedAt,
    createdAt: row.createdAt,
    invitedByName: row.invitedByName,
    acceptedByName: row.acceptedByUserId
      ? (acceptedNamesById.get(row.acceptedByUserId) ?? null)
      : null,
  }));
}

export async function createTripInvitation(
  userId: string,
  tripId: string,
  rawInput: CreateInvitationInput,
) {
  await requireTripRole(userId, tripId, ["owner"]);

  const parsed = createInvitationSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "邀請設定格式無效",
    );
  }

  const rawToken = generateRawInviteToken();
  const tokenHash = hashInviteToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + parsed.data.expiresInDays * 24 * 60 * 60 * 1000,
  );

  const db = getDb();

  return db.transaction(async (tx) => {
    const [invitation] = await tx
      .insert(tripInvitations)
      .values({
        tripId,
        invitedByUserId: userId,
        role: parsed.data.role,
        tokenHash,
        expiresAt,
        createdAt: now,
      })
      .returning();

    if (!invitation) {
      throw new AppError("INTERNAL_ERROR", "建立邀請連結失敗");
    }

    await touchTripUpdatedAt(tx, tripId);

    return { invitation, rawToken };
  });
}

export async function revokeTripInvitation(
  userId: string,
  tripId: string,
  invitationId: string,
) {
  await requireTripRole(userId, tripId, ["owner"]);
  const db = getDb();

  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(tripInvitations)
      .where(
        and(
          eq(tripInvitations.id, invitationId),
          eq(tripInvitations.tripId, tripId),
        ),
      )
      .limit(1);

    if (!existing) {
      throw new AppError("NOT_FOUND", "找不到指定的邀請紀錄");
    }

    if (existing.acceptedAt) {
      throw new AppError("VALIDATION_ERROR", "此邀請已被接受，無法撤銷");
    }

    if (existing.revokedAt) {
      throw new AppError("VALIDATION_ERROR", "此邀請連結已撤銷");
    }

    const [revoked] = await tx
      .update(tripInvitations)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(tripInvitations.id, invitationId),
          eq(tripInvitations.tripId, tripId),
        ),
      )
      .returning();

    if (!revoked) {
      throw new AppError("NOT_FOUND", "找不到指定的邀請紀錄");
    }

    await touchTripUpdatedAt(tx, tripId);
    return revoked;
  });
}

export async function getInvitationPreview(
  rawToken: string,
  viewerUserId?: string,
): Promise<InvitationPreview> {
  if (!isValidRawInviteTokenFormat(rawToken)) {
    throw new AppError("NOT_FOUND", "邀請連結無效或不存在");
  }

  const tokenHash = hashInviteToken(rawToken);
  const db = getDb();

  const [row] = await db
    .select({
      id: tripInvitations.id,
      role: tripInvitations.role,
      expiresAt: tripInvitations.expiresAt,
      acceptedAt: tripInvitations.acceptedAt,
      revokedAt: tripInvitations.revokedAt,
      inviterName: user.name,
      tripId: trips.id,
      tripTitle: trips.title,
      tripDestination: trips.destination,
      tripStartDate: trips.startDate,
      tripEndDate: trips.endDate,
    })
    .from(tripInvitations)
    .innerJoin(trips, eq(tripInvitations.tripId, trips.id))
    .innerJoin(user, eq(tripInvitations.invitedByUserId, user.id))
    .where(eq(tripInvitations.tokenHash, tokenHash))
    .limit(1);

  if (!row) {
    throw new AppError("NOT_FOUND", "邀請連結無效或不存在");
  }

  let alreadyMember = false;
  if (viewerUserId) {
    const [existingMember] = await db
      .select({ id: tripMembers.id })
      .from(tripMembers)
      .where(
        and(
          eq(tripMembers.tripId, row.tripId),
          eq(tripMembers.userId, viewerUserId),
        ),
      )
      .limit(1);
    alreadyMember = Boolean(existingMember);
  }

  return {
    id: row.id,
    role: row.role === "editor" ? "editor" : "viewer",
    status: computeInvitationStatus(row),
    expiresAt: row.expiresAt,
    alreadyMember,
    inviterName: row.inviterName,
    trip: {
      id: row.tripId,
      title: row.tripTitle,
      destination: row.tripDestination,
      startDate: row.tripStartDate,
      endDate: row.tripEndDate,
    },
  };
}

export async function acceptTripInvitation(
  userId: string,
  rawToken: string,
): Promise<{ tripId: string; role: InvitableRole }> {
  if (!isValidRawInviteTokenFormat(rawToken)) {
    throw new AppError("NOT_FOUND", "邀請連結無效或不存在");
  }

  const tokenHash = hashInviteToken(rawToken);
  const db = getDb();
  const now = new Date();

  return db.transaction(async (tx) => {
    const [inv] = await tx
      .select()
      .from(tripInvitations)
      .where(eq(tripInvitations.tokenHash, tokenHash))
      .limit(1);

    if (!inv) {
      throw new AppError("NOT_FOUND", "邀請連結無效或不存在");
    }

    if (inv.revokedAt) {
      throw new AppError("VALIDATION_ERROR", "此邀請連結已被撤銷");
    }

    if (inv.acceptedAt) {
      throw new AppError("VALIDATION_ERROR", "此邀請連結已被使用");
    }

    if (inv.expiresAt.getTime() <= now.getTime()) {
      throw new AppError("VALIDATION_ERROR", "此邀請連結已過期");
    }

    if (inv.role !== "editor" && inv.role !== "viewer") {
      throw new AppError("VALIDATION_ERROR", "無效的邀請角色");
    }

    const [targetTrip] = await tx
      .select({ archivedAt: trips.archivedAt })
      .from(trips)
      .where(eq(trips.id, inv.tripId))
      .limit(1);

    if (!targetTrip) {
      throw new AppError("NOT_FOUND", "找不到旅程");
    }

    if (targetTrip.archivedAt !== null) {
      throw new AppError(
        "FORBIDDEN",
        "此旅程已歸檔鎖定，無法加入新成員",
        { details: { reason: TRIP_ARCHIVED_REASON } },
      );
    }

    const [existingMember] = await tx
      .select({ id: tripMembers.id })
      .from(tripMembers)
      .where(
        and(
          eq(tripMembers.tripId, inv.tripId),
          eq(tripMembers.userId, userId),
        ),
      )
      .limit(1);

    if (existingMember) {
      throw new AppError("VALIDATION_ERROR", "你已是此旅程的成員");
    }

    // Atomic single-use claim: prevents concurrent replay.
    const [claimed] = await tx
      .update(tripInvitations)
      .set({
        acceptedAt: now,
        acceptedByUserId: userId,
      })
      .where(
        and(
          eq(tripInvitations.id, inv.id),
          isNull(tripInvitations.acceptedAt),
          isNull(tripInvitations.revokedAt),
          gt(tripInvitations.expiresAt, now),
        ),
      )
      .returning();

    if (!claimed) {
      throw new AppError("VALIDATION_ERROR", "此邀請連結已被使用或已失效");
    }

    await tx.insert(tripMembers).values({
      tripId: inv.tripId,
      userId,
      role: inv.role,
    });

    await touchTripUpdatedAt(tx, inv.tripId);
    await recordTripActivity(tx, {
      tripId: inv.tripId,
      actorUserId: userId,
      actionType: "member.joined",
      entityType: "member",
      entitySummary: `新旅伴透過邀請加入旅程（${inv.role}）`,
    });

    return {
      tripId: inv.tripId,
      role: inv.role,
    };
  });
}
