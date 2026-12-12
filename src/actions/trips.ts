"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  cloneTripBlueprintSchema,
  createTripSchema,
  deleteTripConfirmSchema,
  setTripArchivedSchema,
  updateTripEmergencyAndLinksSchema,
  updateTripSchema,
  updateTripTimezoneSchema,
  type CloneTripBlueprintInput,
  type CreateTripInput,
  type UpdateTripInput,
  type UpdateTripTimezoneInput,
} from "@/lib/validations/trip";
import { AppError } from "@/services/errors";
import {
  cloneTripFromBlueprint,
  createTrip,
  deleteTrip,
  setTripArchived,
  updateTrip,
  updateTripEmergencyAndLinks,
  updateTripTimezone,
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

export async function setTripArchivedAction(
  tripId: string,
  archived: boolean,
): Promise<ActionResult<{ trip: TripRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再變更旅程歸檔狀態",
      };
    }

    const input = setTripArchivedSchema.parse({ archived });
    const result = await setTripArchived(
      session.user.id,
      tripId,
      input.archived,
    );
    revalidatePath("/trips");
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/trips/${tripId}/today`);
    revalidatePath(`/trips/${tripId}/expenses`);
    revalidatePath(`/trips/${tripId}/shopping`);
    revalidatePath(`/trips/${tripId}/tickets`);
    revalidatePath(`/trips/${tripId}/packing`);
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function cloneTripBlueprintAction(
  sourceTripId: string,
  rawInput: CloneTripBlueprintInput,
): Promise<ActionResult<{ trip: TripRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再複製旅程藍圖",
      };
    }

    const input = cloneTripBlueprintSchema.parse(rawInput);
    const result = await cloneTripFromBlueprint(
      session.user.id,
      sourceTripId,
      input,
    );
    revalidatePath("/trips");
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripTimezoneAction(
  tripId: string,
  rawInput: UpdateTripTimezoneInput,
): Promise<ActionResult<{ trip: TripRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新旅程時區",
      };
    }

    const input = updateTripTimezoneSchema.parse(rawInput);
    const trip = await updateTripTimezone(session.user.id, tripId, input);
    revalidatePath("/trips");
    revalidatePath(`/trips/${tripId}`);
    revalidatePath(`/trips/${tripId}/today`);
    revalidatePath(`/trips/${tripId}/settings`);
    return { ok: true, data: { trip } };
  } catch (error) {
    return toActionError(error);
  }
}
