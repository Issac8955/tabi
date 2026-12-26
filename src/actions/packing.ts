"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import {
  copyPackingTemplateSchema,
  createPackingItemSchema,
  updatePackingItemSchema,
  type CopyPackingTemplateInput,
  type CreatePackingItemInput,
  type UpdatePackingItemInput,
} from "@/lib/validations/packing";
import { AppError } from "@/services/errors";
import {
  copyPackingTemplateFromTrip,
  createPackingItem,
  deletePackingItem,
  togglePackingItem,
  updatePackingItem,
  type PackingItemDetail,
} from "@/services/packing";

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
      message: error.issues[0]?.message ?? "打包清單輸入資料格式驗證失敗",
    };
  }

  return {
    ok: false,
    code: "INTERNAL_ERROR",
    message: "操作未能完成，請稍後再試",
  };
}

export async function createPackingItemAction(
  tripId: string,
  rawInput: CreatePackingItemInput,
): Promise<ActionResult<{ item: PackingItemDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增打包項目",
      };
    }

    const input = createPackingItemSchema.parse(rawInput);
    const item = await createPackingItem(session.user.id, tripId, input, {
      onPendingPush: scheduleWebPushDispatch,
    });
    revalidatePath(`/trips/${tripId}/packing`);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updatePackingItemAction(
  tripId: string,
  itemId: string,
  rawInput: UpdatePackingItemInput,
): Promise<ActionResult<{ item: PackingItemDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再修改打包項目",
      };
    }

    const input = updatePackingItemSchema.parse(rawInput);
    const item = await updatePackingItem(
      session.user.id,
      tripId,
      itemId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    revalidatePath(`/trips/${tripId}/packing`);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function togglePackingItemAction(
  tripId: string,
  itemId: string,
  explicitChecked?: boolean,
): Promise<ActionResult<{ item: PackingItemDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再勾選打包項目",
      };
    }

    const item = await togglePackingItem(
      session.user.id,
      tripId,
      itemId,
      explicitChecked,
    );
    revalidatePath(`/trips/${tripId}/packing`);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deletePackingItemAction(
  tripId: string,
  itemId: string,
): Promise<ActionResult<{ deletedItemId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除打包項目",
      };
    }

    const result = await deletePackingItem(session.user.id, tripId, itemId);
    revalidatePath(`/trips/${tripId}/packing`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function copyPackingTemplateAction(
  tripId: string,
  rawInput: CopyPackingTemplateInput,
): Promise<ActionResult<{ copiedCount: number; items: PackingItemDetail[] }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再匯入打包範本",
      };
    }

    const input = copyPackingTemplateSchema.parse(rawInput);
    const result = await copyPackingTemplateFromTrip(
      session.user.id,
      tripId,
      input,
    );
    revalidatePath(`/trips/${tripId}/packing`);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
