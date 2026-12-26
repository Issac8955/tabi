import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { convertShoppingItemToExpenseSchema } from "@/lib/validations/shopping";
import { convertShoppingItemToExpense } from "@/services/shopping";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再將購物項目轉入分帳");
    }

    let rawBody: unknown = {};
    const rawText = await request.text();
    if (rawText.trim().length > 0) {
      try {
        rawBody = JSON.parse(rawText);
      } catch {
        return apiError(
          "VALIDATION_ERROR",
          "請求內容須為有效的 JSON 格式",
          400,
        );
      }
    }

    const { tripId, itemId } = await context.params;
    const input = convertShoppingItemToExpenseSchema.parse(rawBody);
    const result = await convertShoppingItemToExpense(
      session.user.id,
      tripId,
      itemId,
      input,
      { onPendingPush: scheduleWebPushDispatch },
    );
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
