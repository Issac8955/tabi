import { NextResponse } from "next/server";
import { apiError, apiErrorResponse } from "@/lib/api-response";
import { getServerSession } from "@/lib/auth-session";
import { exportTripGroupExpensesCsv } from "@/services/expenses";

export const dynamic = "force-dynamic";

interface RouteContext {
  params: Promise<{ tripId: string }>;
}

export async function GET(_request: Request, context: RouteContext) {
  try {
    const session = await getServerSession();
    if (!session) {
      return apiError("UNAUTHORIZED", "請先登入後再匯出費用明細");
    }

    const { tripId } = await context.params;
    const { filename, csv } = await exportTripGroupExpensesCsv(
      session.user.id,
      tripId,
    );

    const encodedFilename = encodeURIComponent(filename);
    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="tabi-expenses.csv"; filename*=UTF-8''${encodedFilename}`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (error) {
    return apiErrorResponse(error);
  }
}
