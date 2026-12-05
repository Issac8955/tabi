import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { upsertExchangeRateSchema } from "@/lib/validations/expense";
import { upsertTripExchangeRate } from "@/services/expenses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再更新旅程匯率");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = upsertExchangeRateSchema.parse(parsedJson.body);
    const exchangeRate = await upsertTripExchangeRate(
      session.user.id,
      tripId,
      input,
    );
    return apiJson({ exchangeRate }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
