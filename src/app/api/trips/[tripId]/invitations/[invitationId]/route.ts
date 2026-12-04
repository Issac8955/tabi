import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { revokeTripInvitation } from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; invitationId: string }>;
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再撤銷邀請連結");
    }

    const { tripId, invitationId } = await context.params;
    const invitation = await revokeTripInvitation(
      session.user.id,
      tripId,
      invitationId,
    );
    return apiJson(
      {
        invitation: {
          id: invitation.id,
          revokedAt: invitation.revokedAt,
        },
      },
      200,
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
