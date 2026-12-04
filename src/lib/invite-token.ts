import { createHash, randomBytes } from "node:crypto";

const RAW_TOKEN_PATTERN = /^[A-Za-z0-9_-]{32,128}$/;

export function generateRawInviteToken(): string {
  return randomBytes(24).toString("base64url");
}

export function hashInviteToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function isValidRawInviteTokenFormat(rawToken: string): boolean {
  return RAW_TOKEN_PATTERN.test(rawToken);
}
