import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { updateItineraryNoteSchema } from "@/lib/validations/itinerary-note";
import {
  deleteItineraryNote,
  getItineraryNote,
  updateItineraryNote,
} from "@/services/itinerary-notes";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; noteId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視隨手筆記");
    }

    const { tripId, noteId } = await context.params;
    const note = await getItineraryNote(session.user.id, tripId, noteId);
    return apiJson({ note }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function PATCH(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再編輯隨手筆記");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, noteId } = await context.params;
    const input = updateItineraryNoteSchema.parse(parsedJson.body);
    const note = await updateItineraryNote(
      session.user.id,
      tripId,
      noteId,
      input,
    );
    return apiJson({ note }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function DELETE(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再刪除隨手筆記");
    }

    const { tripId, noteId } = await context.params;
    const result = await deleteItineraryNote(session.user.id, tripId, noteId);
    return apiJson(result, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
