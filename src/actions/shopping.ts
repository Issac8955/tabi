"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import {
  convertShoppingItemToExpenseSchema,
  createShoppingItemSchema,
  updateShoppingItemSchema,
  type ConvertShoppingItemToExpenseInput,
  type CreateShoppingItemInput,
  type UpdateShoppingItemInput,
} from "@/lib/validations/shopping";
import { AppError } from "@/services/errors";
import type { ExpenseDetail } from "@/services/expenses";
import {
  convertShoppingItemToExpense,
  createShoppingItem,
  deleteShoppingItem,
  updateShoppingItem,
  type ShoppingItemDetail,
} from "@/services/shopping";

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

function revalidateShoppingAndExpenseRoutes(tripId: string) {
  revalidatePath(`/trips/${tripId}/shopping`);
  revalidatePath(`/trips/${tripId}/expenses`);
  revalidatePath(`/trips/${tripId}/expenses/print`);
}

export async function createShoppingItemAction(
  tripId: string,
  rawInput: CreateShoppingItemInput,
): Promise<ActionResult<{ item: ShoppingItemDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增購物項目",
      };
    }

    const input = createShoppingItemSchema.parse(rawInput);
    const item = await createShoppingItem(session.user.id, tripId, input);
    revalidateShoppingAndExpenseRoutes(tripId);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateShoppingItemAction(
  tripId: string,
  itemId: string,
  rawInput: UpdateShoppingItemInput,
): Promise<ActionResult<{ item: ShoppingItemDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新購物項目",
      };
    }

    const input = updateShoppingItemSchema.parse(rawInput);
    const item = await updateShoppingItem(
      session.user.id,
      tripId,
      itemId,
      input,
    );
    revalidateShoppingAndExpenseRoutes(tripId);
    return { ok: true, data: { item } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteShoppingItemAction(
  tripId: string,
  itemId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除購物項目",
      };
    }

    const result = await deleteShoppingItem(session.user.id, tripId, itemId);
    revalidateShoppingAndExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function convertShoppingItemToExpenseAction(
  tripId: string,
  itemId: string,
  rawInput: ConvertShoppingItemToExpenseInput,
): Promise<ActionResult<{ item: ShoppingItemDetail; expense: ExpenseDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再轉入分帳",
      };
    }

    const input = convertShoppingItemToExpenseSchema.parse(rawInput);
    const result = await convertShoppingItemToExpense(
      session.user.id,
      tripId,
      itemId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    revalidateShoppingAndExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
