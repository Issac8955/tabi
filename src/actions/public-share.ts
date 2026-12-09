"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import { SHARE_UNLOCK_COOKIE_NAME } from "@/lib/share-auth";
import {
  cloneSharedTripSchema,
  updatePublicShareSettingsSchema,
  type CloneSharedTripInput,
  type UpdatePublicShareSettingsInput,
} from "@/lib/validations/share";
import { AppError } from "@/services/errors";
import {
  clonePublicSharedTrip,
  createOrRotateTripPublicShare,
  revokeTripPublicShare,
  updateTripPublicShareSettings,
  type TripPublicShareSummary,
} from "@/services/public-share";
import type { TripRecord } from "@/services/trips";

function toActionError<T>(error: unknown): ActionResult<T> {
  if (error instanceof AppError) {
    return {
      ok: false,
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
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

export async function createOrRotatePublicShareAction(
  tripId: string,
): Promise<
  ActionResult<{
    share: TripPublicShareSummary;
    sharePath: string;
    rawToken: string;
  }>
> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再管理公開分享連結",
      };
    }

    const result = await createOrRotateTripPublicShare(session.user.id, tripId);
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updatePublicShareSettingsAction(
  tripId: string,
  rawInput: UpdatePublicShareSettingsInput,
): Promise<ActionResult<{ share: TripPublicShareSummary }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新公開分享設定",
      };
    }

    const input = updatePublicShareSettingsSchema.parse(rawInput);
    const result = await updateTripPublicShareSettings(session.user.id, tripId, {
      ...input,
      expiresAt:
        input.expiresAt instanceof Date
          ? input.expiresAt.toISOString()
          : input.expiresAt,
    });
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function revokePublicShareAction(
  tripId: string,
): Promise<ActionResult<{ revoked: boolean }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再停用公開分享連結",
      };
    }

    const result = await revokeTripPublicShare(session.user.id, tripId);
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function clonePublicSharedTripAction(
  rawToken: string,
  rawInput: CloneSharedTripInput,
): Promise<ActionResult<{ trip: TripRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再複製行程範本",
      };
    }

    const input = cloneSharedTripSchema.parse(rawInput);
    const unlockCookieValue =
      (await cookies()).get(SHARE_UNLOCK_COOKIE_NAME)?.value ?? null;
    const result = await clonePublicSharedTrip(
      session.user.id,
      rawToken,
      input,
      { unlockCookieValue },
    );
    revalidatePath("/trips");
    revalidatePath(`/share/${rawToken}`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
