import { apiError, apiErrorResponse, apiJson } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { enforceRateLimit } from "@/services/rate-limit";
import { revealVaultItem } from "@/services/vault";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再解密檢視常備匣內容");
    }

    await enforceRateLimit({
      key: `vault:reveal:${session.user.id}`,
      limit: 30,
      windowMs: 60_000,
    });

    const { id } = await context.params;
    const result = await revealVaultItem(session.user.id, id);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
