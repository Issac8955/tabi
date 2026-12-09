import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createShoppingItemSchema } from "@/lib/validations/shopping";
import {
  createShoppingItem,
  getTripShoppingList,
} from "@/services/shopping";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看購物清單");
    }

    const { tripId } = await context.params;
    const overview = await getTripShoppingList(session.user.id, tripId);
    return apiJson(overview, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增購物項目");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createShoppingItemSchema.parse(parsedJson.body);
    const item = await createShoppingItem(session.user.id, tripId, input);
    return apiJson({ item }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
