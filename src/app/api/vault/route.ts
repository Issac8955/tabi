import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createVaultItemSchema } from "@/lib/validations/vault";
import { enforceRateLimit } from "@/services/rate-limit";
import { createVaultItem, listUserVaultItems } from "@/services/vault";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視個人常備匣");
    }

    const items = await listUserVaultItems(session.user.id);
    return apiJson({ items }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增個人常備匣項目");
    }

    await enforceRateLimit({
      key: `vault:write:${session.user.id}`,
      limit: 60,
      windowMs: 60_000,
    });

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const input = createVaultItemSchema.parse(parsedJson.body);
    const item = await createVaultItem(session.user.id, input);
    return apiJson({ item }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
