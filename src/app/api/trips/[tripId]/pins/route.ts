import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createTripPinSchema } from "@/lib/validations/pin";
import { createTripPin, listTripPins } from "@/services/pins";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看常駐地標");
    }

    const { tripId } = await context.params;
    const pins = await listTripPins(session.user.id, tripId);
    return apiJson({ pins }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增常駐地標");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createTripPinSchema.parse(parsedJson.body);
    const pin = await createTripPin(session.user.id, tripId, input);
    return apiJson({ pin }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
