import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createTicketSchema } from "@/lib/validations/ticket";
import { createTicket, getTripTicketsOverview } from "@/services/tickets";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看票證庫");
    }

    const { tripId } = await context.params;
    const overview = await getTripTicketsOverview(session.user.id, tripId);
    return apiJson(overview, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增票證");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId } = await context.params;
    const input = createTicketSchema.parse(parsedJson.body);
    const ticket = await createTicket(session.user.id, tripId, input);
    return apiJson({ ticket }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
