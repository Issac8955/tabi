import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { scheduleWebPushDispatch } from "@/lib/push-dispatch";
import { createPackingItemSchema } from "@/lib/validations/packing";
import { createPackingItem, getTripPackingList } from "@/services/packing";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看打包清單");
    }

    const { tripId } = await context.params;
    const overview = await getTripPackingList(session.user.id, tripId);
    return apiJson(overview, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增打包項目");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createPackingItemSchema.parse(parsedJson.body);
    const item = await createPackingItem(session.user.id, tripId, input, {
      onPendingPush: scheduleWebPushDispatch,
    });
    return apiJson({ item }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
