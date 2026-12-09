import type { ActionErrorCode } from "@/lib/action-result";

export interface AppErrorOptions {
  details?: unknown;
  retryAfterSeconds?: number;
}

export class AppError extends Error {
  readonly code: ActionErrorCode;
  readonly details?: unknown;
  readonly retryAfterSeconds?: number;

  constructor(
    code: ActionErrorCode,
    message: string,
    options?: AppErrorOptions,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.details = options?.details;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}
