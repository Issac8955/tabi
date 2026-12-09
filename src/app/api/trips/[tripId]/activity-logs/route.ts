import { NextResponse } from "next/server";
import { apiError, apiErrorResponse } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { listTripActivityLogs } from "@/services/activity-log";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再查看旅程異動紀錄");
    }

    const { tripId } = await context.params;
    const { searchParams } = new URL(request.url);
    const limitParam = searchParams.get("limit");
    const beforeIdParam = searchParams.get("beforeId")?.trim();
    const beforeCreatedAtParam = searchParams.get("beforeCreatedAt")?.trim();

    let limit: number | undefined;
    if (limitParam !== null && limitParam.trim().length > 0) {
      const parsedLimit = Number(limitParam);
      if (!Number.isInteger(parsedLimit) || parsedLimit < 1 || parsedLimit > 100) {
        return apiError(
          "VALIDATION_ERROR",
          "limit 參數須為 1 至 100 的整數",
          400,
        );
      }
      limit = parsedLimit;
    }

    let beforeCreatedAt: Date | undefined;
    if (beforeCreatedAtParam) {
      const ms = Date.parse(beforeCreatedAtParam);
      if (Number.isNaN(ms)) {
        return apiError("VALIDATION_ERROR", "beforeCreatedAt 時間格式無效", 400);
      }
      beforeCreatedAt = new Date(ms);
    }

    const result = await listTripActivityLogs(session.user.id, tripId, {
      limit,
      beforeId: beforeIdParam || undefined,
      beforeCreatedAt,
    });

    return NextResponse.json(
      { ok: true as const, data: result },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (error) {
    return apiErrorResponse(error);
  }
}
