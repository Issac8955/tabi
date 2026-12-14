import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { restoreDaySnapshot } from "@/services/day-snapshots";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; dayId: string; snapshotId: string }>;
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再還原單日快照");
    }

    const { tripId, dayId, snapshotId } = await context.params;
    const result = await restoreDaySnapshot(
      session.user.id,
      tripId,
      dayId,
      snapshotId,
    );
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
