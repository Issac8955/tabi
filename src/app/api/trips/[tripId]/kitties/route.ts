import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createCashKittySchema } from "@/lib/validations/cash-kitty";
import {
  createCashKitty,
  listTripCashKitties,
} from "@/services/cash-kitties";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視公數現金袋");
    }

    const { tripId } = await context.params;
    const kitties = await listTripCashKitties(session.user.id, tripId);
    return apiJson({ kitties }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再建立公數現金袋");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createCashKittySchema.parse(parsedJson.body);
    const kitty = await createCashKitty(session.user.id, tripId, input);
    return apiJson({ kitty }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
