"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import {
  batchCreateItineraryItemsSchema,
  copyTripDaySchema,
  createItineraryItemSchema,
  moveItineraryItemSchema,
  patchItineraryItemOpsSchema,
  reorderItineraryItemSchema,
  shiftTripDayScheduleSchema,
  swapTripDaysSchema,
  updateItineraryItemSchema,
  updateTripDaySchema,
  type BatchCreateItineraryItemsInput,
  type CopyTripDayInput,
  type CreateItineraryItemInput,
  type MoveItineraryItemInput,
  type PatchItineraryItemOpsInput,
  type ReorderItineraryItemInput,
  type ShiftTripDayScheduleInput,
  type SwapTripDaysInput,
  type UpdateItineraryItemInput,
  type UpdateTripDayInput,
} from "@/lib/validations/itinerary";
import { AppError } from "@/services/errors";
import {
  batchCreateItineraryItems,
  copyTripDay,
  createItineraryItem,
  deleteItineraryItem,
  demoteToPlanBItem,
  moveAndReorderItineraryItem,
  promotePlanBItem,
  reorderItineraryItem,
  shiftTripDaySchedule,
  swapTripDays,
  swapWithPlanBItem,
  toggleWishlistVote,
  updateItineraryItem,
  updateItineraryItemOnTripOps,
  updateTripDay,
  type ItineraryItemRecord,
  type ShiftTripDayScheduleResult,
} from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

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

function revalidateTripRoutes(tripId: string) {
  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath(`/trips/${tripId}/today`);
  revalidatePath(`/trips/${tripId}/print`);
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
      { onPendingPush: scheduleWebPushDispatch },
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

export async function promotePlanBItemAction(
  tripId: string,
  itemId: string,
): Promise<ActionResult<{ item: ItineraryItemRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再調整 Plan B 備案",
      };
    }

    const result = await promotePlanBItem(session.user.id, tripId, itemId);
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function demoteToPlanBItemAction(
  tripId: string,
  itemId: string,
): Promise<ActionResult<{ item: ItineraryItemRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再將項目移入 Plan B 備案",
      };
    }

    const result = await demoteToPlanBItem(session.user.id, tripId, itemId);
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function swapWithPlanBItemAction(
  tripId: string,
  planBItemId: string,
  targetMainItemId: string,
): Promise<
  ActionResult<{
    promotedItem: ItineraryItemRecord;
    demotedItem: ItineraryItemRecord;
  }>
> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再互換 Plan B 備案",
      };
    }

    const result = await swapWithPlanBItem(
      session.user.id,
      tripId,
      planBItemId,
      targetMainItemId,
    );
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function swapTripDaysAction(
  tripId: string,
  rawInput: SwapTripDaysInput,
): Promise<
  ActionResult<{ sourceDayId: string; targetDayId: string; movedCount: number }>
> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再執行整日對調",
      };
    }

    const input = swapTripDaysSchema.parse(rawInput);
    const result = await swapTripDays(session.user.id, tripId, input);
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function copyTripDayAction(
  tripId: string,
  rawInput: CopyTripDayInput,
): Promise<
  ActionResult<{
    sourceDayId: string;
    targetDayId: string;
    copiedItems: ItineraryItemRecord[];
  }>
> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再執行單日複製",
      };
    }

    const input = copyTripDaySchema.parse(rawInput);
    const result = await copyTripDay(session.user.id, tripId, input);
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function batchCreateItineraryItemsAction(
  tripId: string,
  rawInput: BatchCreateItineraryItemsInput,
): Promise<ActionResult<{ items: ItineraryItemRecord[] }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再批次匯入行程",
      };
    }

    const input = batchCreateItineraryItemsSchema.parse(rawInput);
    const result = await batchCreateItineraryItems(
      session.user.id,
      tripId,
      input,
    );
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateItineraryItemOpsAction(
  tripId: string,
  itemId: string,
  rawInput: PatchItineraryItemOpsInput,
): Promise<ActionResult<{ item: ItineraryItemRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新行程現場狀態",
      };
    }

    const input = patchItineraryItemOpsSchema.parse(rawInput);
    const item = await updateItineraryItemOnTripOps(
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

export async function shiftTripDayScheduleAction(
  tripId: string,
  dayIdOrNumber: string | number,
  rawInput: ShiftTripDayScheduleInput,
): Promise<ActionResult<ShiftTripDayScheduleResult>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再調整當日行程時間",
      };
    }

    const input = shiftTripDayScheduleSchema.parse(rawInput);
    const result = await shiftTripDaySchedule(
      session.user.id,
      tripId,
      dayIdOrNumber,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    revalidateTripRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
