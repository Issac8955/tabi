"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  createInvitationSchema,
  updateMemberRoleSchema,
  type CreateInvitationInput,
  type InvitableRole,
  type UpdateMemberRoleInput,
} from "@/lib/validations/collaboration";
import {
  acceptTripInvitation,
  createTripInvitation,
  removeTripMember,
  revokeTripInvitation,
  updateTripMemberRole,
  type TripMemberSummary,
} from "@/services/collaboration";
import { AppError } from "@/services/errors";

function toActionError<T>(error: unknown): ActionResult<T> {
  if (error instanceof AppError) {
    return {
      ok: false,
      code: error.code,
      message: error.message,
    };
  }

  if (error instanceof ZodError) {
    return {
      ok: false,
      code: "VALIDATION_ERROR",
      message: error.issues[0]?.message ?? "輸入資料格式驗證失敗",
    };
  }

  return {
    ok: false,
    code: "INTERNAL_ERROR",
    message: "操作未能完成，請稍後再試",
  };
}

function revalidateCollaborationRoutes(tripId: string) {
  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath(`/trips/${tripId}/settings`);
}

export async function createTripInvitationAction(
  tripId: string,
  rawInput: CreateInvitationInput,
): Promise<
  ActionResult<{
    id: string;
    role: InvitableRole;
    expiresAt: Date;
    rawToken: string;
  }>
> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再建立邀請連結",
      };
    }

    const input = createInvitationSchema.parse(rawInput);
    const result = await createTripInvitation(session.user.id, tripId, input);
    revalidateCollaborationRoutes(tripId);
    return {
      ok: true,
      data: {
        id: result.invitation.id,
        role: result.invitation.role === "editor" ? "editor" : "viewer",
        expiresAt: result.invitation.expiresAt,
        rawToken: result.rawToken,
      },
    };
  } catch (error) {
    return toActionError(error);
  }
}

export async function revokeTripInvitationAction(
  tripId: string,
  invitationId: string,
): Promise<ActionResult<{ id: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再撤銷邀請連結",
      };
    }

    const revoked = await revokeTripInvitation(
      session.user.id,
      tripId,
      invitationId,
    );
    revalidateCollaborationRoutes(tripId);
    return { ok: true, data: { id: revoked.id } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripMemberRoleAction(
  tripId: string,
  memberId: string,
  rawInput: UpdateMemberRoleInput,
): Promise<ActionResult<{ member: TripMemberSummary }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再變更成員權限",
      };
    }

    const input = updateMemberRoleSchema.parse(rawInput);
    const member = await updateTripMemberRole(
      session.user.id,
      tripId,
      memberId,
      input,
    );
    revalidateCollaborationRoutes(tripId);
    return { ok: true, data: { member } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function removeTripMemberAction(
  tripId: string,
  memberId: string,
): Promise<ActionResult<{ removedMemberId: string; selfRemoved: boolean }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再移除成員",
      };
    }

    const result = await removeTripMember(session.user.id, tripId, memberId);
    revalidateCollaborationRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function acceptTripInvitationAction(
  rawToken: string,
): Promise<ActionResult<{ tripId: string; role: InvitableRole }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再接受旅程邀請",
      };
    }

    const result = await acceptTripInvitation(session.user.id, rawToken);
    revalidateCollaborationRoutes(result.tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
