import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import {
  createOrRotateTripPublicShare,
  getTripPublicShareStatus,
  revokeTripPublicShare,
} from "@/services/public-share";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看公開分享設定");
    }

    const { tripId } = await context.params;
    const status = await getTripPublicShareStatus(session.user.id, tripId);
    return apiJson(status, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再產生公開分享連結");
    }

    const { tripId } = await context.params;
    const result = await createOrRotateTripPublicShare(session.user.id, tripId);
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再停用公開分享連結");
    }

    const { tripId } = await context.params;
    const result = await revokeTripPublicShare(session.user.id, tripId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
