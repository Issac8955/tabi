import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { upsertTransitLegSchema } from "@/lib/validations/transit-legs";
import {
  listTripTransitLegs,
  upsertTripTransitLeg,
} from "@/services/transit-legs";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視交通銜接資訊");
    }

    const { tripId } = await context.params;
    const transitLegs = await listTripTransitLegs(session.user.id, tripId);
    return apiJson({ transitLegs }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再儲存交通銜接資訊");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = upsertTransitLegSchema.parse(parsedJson.body);
    const leg = await upsertTripTransitLeg(session.user.id, tripId, input);
    return apiJson({ leg }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
