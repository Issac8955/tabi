"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  createItineraryItemSchema,
  moveItineraryItemSchema,
  reorderItineraryItemSchema,
  updateItineraryItemSchema,
  updateTripDaySchema,
  type CreateItineraryItemInput,
  type MoveItineraryItemInput,
  type ReorderItineraryItemInput,
  type UpdateItineraryItemInput,
  type UpdateTripDayInput,
} from "@/lib/validations/itinerary";
import { AppError } from "@/services/errors";
import {
  createItineraryItem,
  deleteItineraryItem,
  moveAndReorderItineraryItem,
  reorderItineraryItem,
  toggleWishlistVote,
  updateItineraryItem,
  updateTripDay,
  type ItineraryItemRecord,
} from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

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

function revalidateTripRoutes(tripId: string) {
  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath(`/trips/${tripId}/today`);
}

export async function createItineraryItemAction(
  tripId: string,
  rawInput: CreateItineraryItemInput,
): Promise<ActionResult<{ item: ItineraryItemRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增行程項目",
      };
    }

    const input = createItineraryItemSchema.parse(rawInput);
    const item = await createItineraryItem(session.user.id, tripId, input);
    revalidateTripRoutes(tripId);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateItineraryItemAction(
  tripId: string,
  itemId: string,
  rawInput: UpdateItineraryItemInput,
): Promise<ActionResult<{ item: ItineraryItemRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再修改行程項目",
      };
    }

    const input = updateItineraryItemSchema.parse(rawInput);
    const item = await updateItineraryItem(
      session.user.id,
      tripId,
      itemId,
      input,
    );
    revalidateTripRoutes(tripId);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteItineraryItemAction(
  tripId: string,
  itemId: string,
): Promise<ActionResult<{ deletedItemId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除行程項目",
      };
    }

    const result = await deleteItineraryItem(session.user.id, tripId, itemId);
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function reorderItineraryItemAction(
  tripId: string,
  rawInput: ReorderItineraryItemInput,
): Promise<ActionResult<{ items: ItineraryItemRecord[] }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再調整排序",
      };
    }

    const input = reorderItineraryItemSchema.parse(rawInput);
    const items = await reorderItineraryItem(session.user.id, tripId, input);
    revalidateTripRoutes(tripId);
    return { ok: true, data: { items } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripDayAction(
  tripId: string,
  tripDayId: string,
  rawInput: UpdateTripDayInput,
): Promise<ActionResult<{ day: TripDayRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新當日資訊",
      };
    }

    const input = updateTripDaySchema.parse(rawInput);
    const day = await updateTripDay(session.user.id, tripId, tripDayId, input);
    revalidateTripRoutes(tripId);
    return { ok: true, data: { day } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function moveItineraryItemAction(
  tripId: string,
  rawInput: MoveItineraryItemInput,
): Promise<ActionResult<{ items: ItineraryItemRecord[] }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再移動或排序行程",
      };
    }

    const input = moveItineraryItemSchema.parse(rawInput);
    const items = await moveAndReorderItineraryItem(
      session.user.id,
      tripId,
      input,
    );
    revalidateTripRoutes(tripId);
    return { ok: true, data: { items } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function toggleWishlistVoteAction(
  tripId: string,
  itemId: string,
): Promise<ActionResult<{ itemId: string; voted: boolean; voteCount: number }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再進行靈感投票",
      };
    }

    const result = await toggleWishlistVote(session.user.id, tripId, itemId);
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
