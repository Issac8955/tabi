import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createItineraryNoteSchema } from "@/lib/validations/itinerary-note";
import {
  createItineraryNote,
  listItemItineraryNotes,
} from "@/services/itinerary-notes";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string; itemId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再檢視隨手筆記");
    }

    const { tripId, itemId } = await context.params;
    const notes = await listItemItineraryNotes(session.user.id, tripId, itemId);
    return apiJson({ notes }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再新增隨手筆記");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const { tripId, itemId } = await context.params;
    const input = createItineraryNoteSchema.parse(parsedJson.body);
    const note = await createItineraryNote(
      session.user.id,
      tripId,
      itemId,
      input,
    );
    return apiJson({ note }, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
