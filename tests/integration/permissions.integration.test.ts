import { createId } from "@paralleldrive/cuid2";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getDb } from "@/db";
import { tripMembers, trips, user } from "@/db/schema";
import { AppError } from "@/services/errors";
import { requireTripRole } from "@/services/permissions";
import {
  closeTestDb,
  ensureTestDbMigrated,
  truncateAllTables,
} from "../helpers/db";

describe("requireTripRole anti-IDOR permission guard (integration)", () => {
  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  beforeEach(async () => {
    await truncateAllTables();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it("returns NOT_FOUND for non-members and non-existent trips, FORBIDDEN for insufficient roles, and membership when allowed", async () => {
    const db = getDb();

    const [ownerUser] = await db
      .insert(user)
      .values({
        name: "旅程擁有者",
        email: `owner-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    const [viewerUser] = await db
      .insert(user)
      .values({
        name: "檢視旅伴",
        email: `viewer-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    const [outsiderUser] = await db
      .insert(user)
      .values({
        name: "路人甲",
        email: `outsider-${createId()}@example.com`,
        emailVerified: false,
      })
      .returning();

    const [trip] = await db
      .insert(trips)
      .values({
        title: "京都漫步",
        destination: "京都",
        startDate: "2026-11-10",
        endDate: "2026-11-14",
        timezone: "Asia/Tokyo",
      })
      .returning();

    await db.insert(tripMembers).values([
      { tripId: trip!.id, userId: ownerUser!.id, role: "owner" },
      { tripId: trip!.id, userId: viewerUser!.id, role: "viewer" },
    ]);

    // Non-member receives NOT_FOUND (anti-IDOR)
    await expect(
      requireTripRole(outsiderUser!.id, trip!.id, ["owner", "editor", "viewer"]),
    ).rejects.toMatchObject({
      name: "AppError",
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    // Non-existent trip receives NOT_FOUND
    await expect(
      requireTripRole(ownerUser!.id, createId(), ["owner"]),
    ).rejects.toMatchObject({
      name: "AppError",
      code: "NOT_FOUND",
    } satisfies Partial<AppError>);

    // Viewer attempting write role receives FORBIDDEN
    await expect(
      requireTripRole(viewerUser!.id, trip!.id, ["owner", "editor"]),
    ).rejects.toMatchObject({
      name: "AppError",
      code: "FORBIDDEN",
    } satisfies Partial<AppError>);

    // Viewer with read permission succeeds
    const viewerMembership = await requireTripRole(viewerUser!.id, trip!.id, [
      "owner",
      "editor",
      "viewer",
    ]);
    expect(viewerMembership.role).toBe("viewer");
    expect(viewerMembership.tripId).toBe(trip!.id);

    // Owner with owner permission succeeds
    const ownerMembership = await requireTripRole(ownerUser!.id, trip!.id, [
      "owner",
    ]);
    expect(ownerMembership.role).toBe("owner");
  });
});
