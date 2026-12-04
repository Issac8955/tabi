import { describe, expect, it } from "vitest";
import {
  generateRawInviteToken,
  hashInviteToken,
  isValidRawInviteTokenFormat,
} from "@/lib/invite-token";
import {
  createInvitationSchema,
  updateMemberRoleSchema,
} from "@/lib/validations/collaboration";

describe("invite token crypto helpers", () => {
  it("generates unique URL-safe tokens and deterministic SHA-256 hex hashes", () => {
    const tokenA = generateRawInviteToken();
    const tokenB = generateRawInviteToken();

    expect(tokenA).not.toBe(tokenB);
    expect(tokenA.length).toBeGreaterThanOrEqual(32);
    expect(isValidRawInviteTokenFormat(tokenA)).toBe(true);
    expect(isValidRawInviteTokenFormat("invalid space token")).toBe(false);
    expect(isValidRawInviteTokenFormat("short")).toBe(false);

    const hashA1 = hashInviteToken(tokenA);
    const hashA2 = hashInviteToken(tokenA);
    expect(hashA1).toBe(hashA2);
    expect(hashA1).toMatch(/^[a-f0-9]{64}$/);
    expect(hashA1).not.toBe(tokenA);
  });
});

describe("collaboration Zod validation schemas", () => {
  it("validates invitation creation inputs and rejects owner role or invalid expiry", () => {
    const valid = createInvitationSchema.safeParse({ role: "editor" });
    expect(valid.success).toBe(true);
    if (valid.success) {
      expect(valid.data.expiresInDays).toBe(7);
    }

    expect(
      createInvitationSchema.safeParse({ role: "viewer", expiresInDays: 30 })
        .success,
    ).toBe(true);

    expect(
      createInvitationSchema.safeParse({ role: "owner", expiresInDays: 7 })
        .success,
    ).toBe(false);

    expect(
      createInvitationSchema.safeParse({ role: "editor", expiresInDays: 0 })
        .success,
    ).toBe(false);

    expect(
      createInvitationSchema.safeParse({ role: "editor", expiresInDays: 31 })
        .success,
    ).toBe(false);
  });

  it("validates member role updates and forbids assigning owner", () => {
    expect(updateMemberRoleSchema.safeParse({ role: "editor" }).success).toBe(
      true,
    );
    expect(updateMemberRoleSchema.safeParse({ role: "viewer" }).success).toBe(
      true,
    );
    expect(updateMemberRoleSchema.safeParse({ role: "owner" }).success).toBe(
      false,
    );
  });
});
