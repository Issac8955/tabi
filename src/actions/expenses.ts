"use server";

import { revalidatePath } from "next/cache";
import { ZodError } from "zod";
import type { ActionResult } from "@/lib/action-result";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import {
  createCashKittyContributionSchema,
  createCashKittySchema,
  type CreateCashKittyContributionInput,
  type CreateCashKittyInput,
} from "@/lib/validations/cash-kitty";
import {
  createExpenseSchema,
  createSettlementSchema,
  updateExpenseSchema,
  upsertExchangeRateSchema,
  type CreateExpenseInput,
  type CreateSettlementInput,
  type UpdateExpenseInput,
  type UpsertExchangeRateInput,
} from "@/lib/validations/expense";
import {
  createFxBatchSchema,
  type CreateFxBatchInput,
} from "@/lib/validations/fx-batch";
import {
  createSplitPresetSchema,
  type CreateSplitPresetInput,
} from "@/lib/validations/split-preset";
import {
  updateTripFinanceSettingsSchema,
  type UpdateTripFinanceSettingsInput,
} from "@/lib/validations/trip";
import {
  createCashKitty,
  createCashKittyContribution,
  deleteCashKitty,
  deleteCashKittyContribution,
  type CashKittyContributionDetail,
  type CashKittyDetail,
} from "@/services/cash-kitties";
import { AppError } from "@/services/errors";
import {
  createExpense,
  createSettlement,
  deleteExpense,
  deleteSettlement,
  updateExpense,
  upsertTripExchangeRate,
  type ExpenseDetail,
  type SettlementDetail,
  type TripExchangeRateRecord,
} from "@/services/expenses";
import {
  createUserFxBatch,
  deleteUserFxBatch,
  type UserFxBatchDetail,
} from "@/services/fx-batches";
import {
  createTripSplitPreset,
  deleteTripSplitPreset,
  type SplitPresetDetail,
} from "@/services/split-presets";
import { updateTripFinanceSettings, type TripRecord } from "@/services/trips";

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
  revalidatePath(`/trips/${tripId}/expenses/print`);
  revalidatePath(`/trips/${tripId}/settings`);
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
    const expense = await createExpense(session.user.id, tripId, input, {
      onPendingPush: scheduleWebPushDispatch,
    });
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

export async function createSettlementAction(
  tripId: string,
  rawInput: CreateSettlementInput,
): Promise<ActionResult<{ settlement: SettlementDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再記錄還款銷帳",
      };
    }

    const input = createSettlementSchema.parse(rawInput);
    const settlement = await createSettlement(session.user.id, tripId, input);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { settlement } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteSettlementAction(
  tripId: string,
  settlementId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除銷帳紀錄",
      };
    }

    const result = await deleteSettlement(
      session.user.id,
      tripId,
      settlementId,
    );
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function updateTripFinanceSettingsAction(
  tripId: string,
  rawInput: UpdateTripFinanceSettingsInput,
): Promise<ActionResult<{ trip: TripRecord }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再更新旅程財務設定",
      };
    }

    const input = updateTripFinanceSettingsSchema.parse(rawInput);
    const trip = await updateTripFinanceSettings(
      session.user.id,
      tripId,
      input,
    );
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { trip } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createCashKittyAction(
  tripId: string,
  rawInput: CreateCashKittyInput,
): Promise<ActionResult<{ kitty: CashKittyDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再建立公數現金袋",
      };
    }

    const input = createCashKittySchema.parse(rawInput);
    const kitty = await createCashKitty(session.user.id, tripId, input);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { kitty } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteCashKittyAction(
  tripId: string,
  kittyId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除公數現金袋",
      };
    }

    const result = await deleteCashKitty(session.user.id, tripId, kittyId);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createCashKittyContributionAction(
  tripId: string,
  kittyId: string,
  rawInput: CreateCashKittyContributionInput,
): Promise<ActionResult<{ contribution: CashKittyContributionDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再注資公數現金袋",
      };
    }

    const input = createCashKittyContributionSchema.parse(rawInput);
    const contribution = await createCashKittyContribution(
      session.user.id,
      tripId,
      kittyId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { contribution } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteCashKittyContributionAction(
  tripId: string,
  kittyId: string,
  contributionId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除注資紀錄",
      };
    }

    const result = await deleteCashKittyContribution(
      session.user.id,
      tripId,
      kittyId,
      contributionId,
    );
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createFxBatchAction(
  rawInput: CreateFxBatchInput,
  tripIdForRevalidate?: string | null,
): Promise<ActionResult<{ batch: UserFxBatchDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再新增個人唱錢紀錄",
      };
    }

    const input = createFxBatchSchema.parse(rawInput);
    const batch = await createUserFxBatch(session.user.id, input);
    if (tripIdForRevalidate) {
      revalidateExpenseRoutes(tripIdForRevalidate);
    }
    return { ok: true, data: { batch } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteFxBatchAction(
  batchId: string,
  tripIdForRevalidate?: string | null,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除個人唱錢紀錄",
      };
    }

    const result = await deleteUserFxBatch(session.user.id, batchId);
    if (tripIdForRevalidate) {
      revalidateExpenseRoutes(tripIdForRevalidate);
    }
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}

export async function createSplitPresetAction(
  tripId: string,
  rawInput: CreateSplitPresetInput,
): Promise<ActionResult<{ preset: SplitPresetDetail }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再建立分帳模板",
      };
    }

    const input = createSplitPresetSchema.parse(rawInput);
    const preset = await createTripSplitPreset(session.user.id, tripId, input);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: { preset } };
  } catch (error) {
    return toActionError(error);
  }
}

export async function deleteSplitPresetAction(
  tripId: string,
  presetId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await getServerSession();
    if (!session) {
      return {
        ok: false,
        code: "UNAUTHORIZED",
        message: "請先登入後再刪除分帳模板",
      };
    }

    const result = await deleteTripSplitPreset(session.user.id, tripId, presetId);
    revalidateExpenseRoutes(tripId);
    return { ok: true, data: result };
  } catch (error) {
    return toActionError(error);
  }
}
