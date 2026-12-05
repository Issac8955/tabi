import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateTicketSchema } from "@/lib/validations/ticket";
import { deleteTicket, updateTicket } from "@/services/tickets";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; ticketId: string }>;
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再修改票證");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, ticketId } = await context.params;
    const input = updateTicketSchema.parse(parsedJson.body);
    const ticket = await updateTicket(
      session.user.id,
      tripId,
      ticketId,
      input,
    );
    return apiJson({ ticket }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除票證");
    }

    const { tripId, ticketId } = await context.params;
    const result = await deleteTicket(session.user.id, tripId, ticketId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
