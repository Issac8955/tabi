import {
  apiError,
  apiErrorResponse,
  apiJson,
  readJsonBody,
} from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { createTripSchema } from "@/lib/validations/trip";
import { createTrip, listUserTrips } from "@/services/trips";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再存取旅程");
    }

    const trips = await listUserTrips(session.user.id);
    return apiJson({ trips }, 200);
  } catch (error) {
    return apiErrorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再建立旅程");
    }

    const parsedJson = await readJsonBody(request);
    if (!parsedJson.ok) {
      return parsedJson.response;
    }

    const input = createTripSchema.parse(parsedJson.body);
    const result = await createTrip(session.user.id, input);
    return apiJson(result, 201);
  } catch (error) {
    return apiErrorResponse(error);
  }
}
