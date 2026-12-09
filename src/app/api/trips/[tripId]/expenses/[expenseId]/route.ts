import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateExpenseSchema } from "@/lib/validations/expense";
import {
  deleteExpense,
  getExpenseById,
  updateExpense,
} from "@/services/expenses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; expenseId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看支出紀錄");
    }

    const { tripId, expenseId } = await context.params;
    const expense = await getExpenseById(session.user.id, tripId, expenseId);
    return apiJson({ expense }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再修改支出紀錄");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, expenseId } = await context.params;
    const input = updateExpenseSchema.parse(parsedJson.body);
    const expense = await updateExpense(
      session.user.id,
      tripId,
      expenseId,
      input,
    );
    return apiJson({ expense }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除支出紀錄");
    }

    const { tripId, expenseId } = await context.params;
    const result = await deleteExpense(session.user.id, tripId, expenseId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
