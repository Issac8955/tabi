"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  cloneSharedTripSchema,
  type CloneSharedTripInput,
} from "@/lib/validations/share";
import { AppError } from "@/services/errors";
import {
  clonePublicSharedTrip,
  createOrRotateTripPublicShare,
  revokeTripPublicShare,
  type TripPublicShareSummary,
} from "@/services/public-share";
import type { TripRecord } from "@/services/trips";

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
    const result = await clonePublicSharedTrip(
      session.user.id,
      rawToken,
      input,
    );
    revalidatePath("/trips");
    revalidatePath(`/share/${rawToken}`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
