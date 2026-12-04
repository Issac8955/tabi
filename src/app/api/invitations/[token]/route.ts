import { apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { getInvitationPreview } from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ token: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    const { token } = await context.params;
    const preview = await getInvitationPreview(token, session?.user.id);
    return apiJson({ preview }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
