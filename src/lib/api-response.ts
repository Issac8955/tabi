import { NextResponse } from "next/server";
import { ZodError } from "zod";
import type { ActionErrorCode } from "@/lib/action-result";
import { AppError } from "@/services/errors";

const ERROR_STATUS_MAP: Record<ActionErrorCode, number> = {
  UNAUTHORIZED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  GONE: 410,
  VALIDATION_ERROR: 400,
  CONFLICT: 409,
  TOO_MANY_REQUESTS: 429,
  INTERNAL_ERROR: 500,
};

export function apiJson<T>(data: T, status = 200) {
  return NextResponse.json(
    { ok: true as const, data },
    {
      status,
      headers: {
        "Cache-Control": "no-store",
      },
    },
  );
}

export function apiError(
  code: ActionErrorCode,
  message: string,
  status = ERROR_STATUS_MAP[code],
  options?: {
    details?: unknown;
    retryAfterSeconds?: number;
  },
) {
  const payload: Record<string, unknown> = {
    ok: false as const,
    code,
    message,
  };

  if (options?.details !== undefined) {
    payload.details = options.details;
    if (
      typeof options.details === "object" &&
      options.details !== null &&
      "latest" in options.details
    ) {
      payload.latest = (options.details as { latest: unknown }).latest;
    }
  }

  const headers: Record<string, string> = {
    "Cache-Control": "no-store",
  };

  if (
    code === "TOO_MANY_REQUESTS" &&
    typeof options?.retryAfterSeconds === "number" &&
    Number.isFinite(options.retryAfterSeconds)
  ) {
    headers["Retry-After"] = String(
      Math.max(1, Math.ceil(options.retryAfterSeconds)),
    );
  }

  return NextResponse.json(payload, {
    status,
    headers,
  });
}

export function apiErrorResponse(error: unknown) {
  if (error instanceof AppError) {
    return apiError(error.code, error.message, ERROR_STATUS_MAP[error.code], {
      details: error.details,
      retryAfterSeconds: error.retryAfterSeconds,
    });
  }

  if (error instanceof ZodError) {
    const firstMessage =
      error.issues[0]?.message ?? "輸入資料格式驗證失敗";
    return apiError("VALIDATION_ERROR", firstMessage, 400);
  }

  return apiError("INTERNAL_ERROR", "系統發生異常，請稍後再試", 500);
}

export async function readJsonBody(request: Request): Promise<
  | { ok: true; body: unknown }
  | { ok: false; response: NextResponse }
> {
  try {
    const body: unknown = await request.json();
    return { ok: true, body };
  } catch {
    return {
      ok: false,
      response: apiError("VALIDATION_ERROR", "請求內容須為有效的 JSON 格式", 400),
    };
  }
}
