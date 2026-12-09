import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { deleteSettlement } from "@/services/expenses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; settlementId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除銷帳紀錄");
    }

    const { tripId, settlementId } = await context.params;
    const result = await deleteSettlement(
      session.user.id,
      tripId,
      settlementId,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
