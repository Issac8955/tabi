"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  createTripPinSchema,
  updateTripPinSchema,
  type CreateTripPinInput,
  type UpdateTripPinInput,
} from "@/lib/validations/pin";
import { AppError } from "@/services/errors";
import {
  createTripPin,
  deleteTripPin,
  updateTripPin,
  type TripPinRecord,
} from "@/services/pins";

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
      message: error.issues[0]?.message ?? "地標資料格式驗證失敗",
    };
  }

  return {
    ok: false,
    code: "INTERNAL_ERROR",
    message: "操作未能完成，請稍後再試",
  };
}

export async function createTripPinAction(
  tripId: string,
  rawInput: CreateTripPinInput,
): Promise<ActionResult<{ pin: TripPinRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增常駐地標",
      };
    }

    const input = createTripPinSchema.parse(rawInput);
    const pin = await createTripPin(session.user.id, tripId, input);
    revalidatePath(`/trips/${tripId}`);
    return { ok: true, data: { pin } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripPinAction(
  tripId: string,
  pinId: string,
  rawInput: UpdateTripPinInput,
): Promise<ActionResult<{ pin: TripPinRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新常駐地標",
      };
    }

    const input = updateTripPinSchema.parse(rawInput);
    const pin = await updateTripPin(session.user.id, tripId, pinId, input);
    revalidatePath(`/trips/${tripId}`);
    return { ok: true, data: { pin } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteTripPinAction(
  tripId: string,
  pinId: string,
): Promise<ActionResult<{ deletedPinId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除常駐地標",
      };
    }

    const result = await deleteTripPin(session.user.id, tripId, pinId);
    revalidatePath(`/trips/${tripId}`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
