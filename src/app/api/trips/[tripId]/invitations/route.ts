import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createInvitationSchema } from "@/lib/validations/collaboration";
import {
  createTripInvitation,
  listTripInvitations,
} from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看邀請紀錄");
    }

    const { tripId } = await context.params;
    const invitations = await listTripInvitations(session.user.id, tripId);
    return apiJson({ invitations }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再建立邀請連結");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createInvitationSchema.parse(parsedJson.body);
    const result = await createTripInvitation(session.user.id, tripId, input);
    return apiJson(
      {
        invitation: {
          id: result.invitation.id,
          tripId: result.invitation.tripId,
          role: result.invitation.role,
          expiresAt: result.invitation.expiresAt,
          createdAt: result.invitation.createdAt,
        },
        rawToken: result.rawToken,
      },
      201,
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
