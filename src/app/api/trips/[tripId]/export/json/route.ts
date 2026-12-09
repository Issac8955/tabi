import { NextResponse } from "next/server";
import { apiError, apiErrorResponse } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { exportTripJsonBackup } from "@/services/export";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再匯出旅程 JSON 備份");
    }

    const { tripId } = await context.params;
    const payload = await exportTripJsonBackup(session.user.id, tripId);
    const safeId = tripId.replace(/[^a-zA-Z0-9_-]/g, "") || "trip";
    const filename = `tabi-backup-${safeId}.json`;

    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
