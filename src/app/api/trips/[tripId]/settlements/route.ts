import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createSettlementSchema } from "@/lib/validations/expense";
import { createSettlement, listSettlements } from "@/services/expenses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看銷帳紀錄");
    }

    const { tripId } = await context.params;
    const settlements = await listSettlements(session.user.id, tripId);
    return apiJson({ settlements }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增銷帳紀錄");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createSettlementSchema.parse(parsedJson.body);
    const settlement = await createSettlement(session.user.id, tripId, input);
    return apiJson({ settlement }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
