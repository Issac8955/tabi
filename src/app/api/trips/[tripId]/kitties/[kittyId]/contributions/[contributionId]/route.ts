import {
  apiError,
  apiErrorResponse,
  apiJson,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { deleteCashKittyContribution } from "@/services/cash-kitties";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; kittyId: string; contributionId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除注資紀錄");
    }

    const { tripId, kittyId, contributionId } = await context.params;
    const result = await deleteCashKittyContribution(
      session.user.id,
      tripId,
      kittyId,
      contributionId,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
