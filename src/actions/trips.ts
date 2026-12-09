"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  createTripSchema,
  deleteTripConfirmSchema,
  updateTripEmergencyAndLinksSchema,
  updateTripSchema,
  type CreateTripInput,
  type UpdateTripInput,
} from "@/lib/validations/trip";
import { AppError } from "@/services/errors";
import {
  createTrip,
  deleteTrip,
  updateTrip,
  updateTripEmergencyAndLinks,
  type TripDayRecord,
  type TripRecord,
} from "@/services/trips";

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

export async function createTripAction(
  rawInput: CreateTripInput,
): Promise<ActionResult<{ trip: TripRecord; days: TripDayRecord[] }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再建立旅程",
      };
    }

    const input = createTripSchema.parse(rawInput);
    const result = await createTrip(session.user.id, input);
    revalidatePath("/trips");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripAction(
  tripId: string,
  rawInput: UpdateTripInput,
): Promise<
  ActionResult<{
    trip: TripRecord;
    days: TripDayRecord[];
    movedToWishlistCount: number;
  }>
> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再修改旅程",
      };
    }

    const input = updateTripSchema.parse(rawInput);
    const result = await updateTrip(session.user.id, tripId, input);
    revalidatePath("/trips");
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteTripAction(
  tripId: string,
  confirmTitle: string,
): Promise<ActionResult<{ deletedTripId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除旅程",
      };
    }

    const parsed = deleteTripConfirmSchema.parse({ confirmTitle });
    const result = await deleteTrip(session.user.id, tripId, {
      confirmTitle: parsed.confirmTitle,
    });
    revalidatePath("/trips");
    revalidatePath(`/trips/${tripId}`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripEmergencyAndLinksAction(
  tripId: string,
  rawInput: unknown,
): Promise<ActionResult<{ trip: TripRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新緊急資訊與常用連結",
      };
    }

    const input = updateTripEmergencyAndLinksSchema.parse(rawInput);
    const trip = await updateTripEmergencyAndLinks(
      session.user.id,
      tripId,
      input,
    );
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/trips/${tripId}/tickets`);
    revalidatePath(`/trips/${tripId}/packing`);
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: { trip } };
  } catch (error) {
    return toActionError(error);
  }
}
