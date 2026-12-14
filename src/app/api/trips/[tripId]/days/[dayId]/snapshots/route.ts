import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createDaySnapshotSchema } from "@/lib/day-snapshots";
import { createDaySnapshot, listDaySnapshots } from "@/services/day-snapshots";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; dayId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視單日快照");
    }

    const { tripId, dayId } = await context.params;
    const snapshots = await listDaySnapshots(session.user.id, tripId, dayId);
    return apiJson({ snapshots }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再建立單日快照");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, dayId } = await context.params;
    const input = createDaySnapshotSchema.parse(parsedJson.body);
    const snapshot = await createDaySnapshot(
      session.user.id,
      tripId,
      dayId,
      input,
    );
    return apiJson({ snapshot }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
