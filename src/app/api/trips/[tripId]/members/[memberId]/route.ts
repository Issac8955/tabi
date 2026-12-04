import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateMemberRoleSchema } from "@/lib/validations/collaboration";
import {
  removeTripMember,
  updateTripMemberRole,
} from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; memberId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再修改成員權限");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, memberId } = await context.params;
    const input = updateMemberRoleSchema.parse(parsedJson.body);
    const member = await updateTripMemberRole(
      session.user.id,
      tripId,
      memberId,
      input,
    );
    return apiJson({ member }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再移除或退出旅程");
    }

    const { tripId, memberId } = await context.params;
    const result = await removeTripMember(session.user.id, tripId, memberId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
