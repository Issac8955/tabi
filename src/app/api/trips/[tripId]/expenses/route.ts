import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { createExpenseSchema } from "@/lib/validations/expense";
import { createExpense, getTripExpensesOverview } from "@/services/expenses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看記帳與分帳");
    }

    const { tripId } = await context.params;
    const overview = await getTripExpensesOverview(session.user.id, tripId);
    return apiJson(overview, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增支出紀錄");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createExpenseSchema.parse(parsedJson.body);
    const expense = await createExpense(session.user.id, tripId, input, {
      onPendingPush: scheduleWebPushDispatch,
    });
    return apiJson({ expense }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
