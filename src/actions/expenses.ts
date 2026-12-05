"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import {
  createExpenseSchema,
  updateExpenseSchema,
  upsertExchangeRateSchema,
  type CreateExpenseInput,
  type UpdateExpenseInput,
  type UpsertExchangeRateInput,
} from "@/lib/validations/expense";
import { AppError } from "@/services/errors";
import {
  createExpense,
  deleteExpense,
  updateExpense,
  upsertTripExchangeRate,
  type ExpenseDetail,
  type TripExchangeRateRecord,
} from "@/services/expenses";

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

function revalidateExpenseRoutes(tripId: string) {
  revalidatePath("/trips");
  revalidatePath(`/trips/${tripId}`);
  revalidatePath(`/trips/${tripId}/expenses`);
}

export async function createExpenseAction(
  tripId: string,
  rawInput: CreateExpenseInput,
): Promise<ActionResult<{ expense: ExpenseDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增支出紀錄",
      };
    }

    const input = createExpenseSchema.parse(rawInput);
    const expense = await createExpense(session.user.id, tripId, input);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { expense } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateExpenseAction(
  tripId: string,
  expenseId: string,
  rawInput: UpdateExpenseInput,
): Promise<ActionResult<{ expense: ExpenseDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再修改支出紀錄",
      };
    }

    const input = updateExpenseSchema.parse(rawInput);
    const expense = await updateExpense(
      session.user.id,
      tripId,
      expenseId,
      input,
    );
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { expense } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteExpenseAction(
  tripId: string,
  expenseId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除支出紀錄",
      };
    }

    const result = await deleteExpense(session.user.id, tripId, expenseId);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function upsertExchangeRateAction(
  tripId: string,
  rawInput: UpsertExchangeRateInput,
): Promise<ActionResult<{ exchangeRate: TripExchangeRateRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新匯率",
      };
    }

    const input = upsertExchangeRateSchema.parse(rawInput);
    const exchangeRate = await upsertTripExchangeRate(
      session.user.id,
      tripId,
      input,
    );
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { exchangeRate } };
  } catch (error) {
    return toActionError(error);
  }
}
