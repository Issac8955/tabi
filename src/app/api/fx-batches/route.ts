import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createFxBatchSchema } from "@/lib/validations/fx-batch";
import {
  createUserFxBatch,
  listUserFxBatches,
} from "@/services/fx-batches";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視個人唱錢成本庫");
    }

    const url = new URL(request.url);
    const targetCurrency = url.searchParams.get("targetCurrency") ?? undefined;
    const tripId = url.searchParams.get("tripId") ?? undefined;

    const overview = await listUserFxBatches(session.user.id, {
      targetCurrency,
      tripId,
    });
    return apiJson(overview, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增個人唱錢紀錄");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const input = createFxBatchSchema.parse(parsedJson.body);
    const batch = await createUserFxBatch(session.user.id, input);
    return apiJson({ batch }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
