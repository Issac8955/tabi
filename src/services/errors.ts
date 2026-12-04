import type { ActionErrorCode } from "@/lib/action-result";

export class AppError extends Error {
  readonly code: ActionErrorCode;

  constructor(code: ActionErrorCode, message: string) {
    super(message);
    this.name = "AppError";
    this.code = code;
  }
}
