import crypto from "node:crypto";

export const SHARE_UNLOCK_COOKIE_NAME = "tabi_share_unlock";

const SCRYPT_KEY_LENGTH = 32;
const DEFAULT_DEV_SECRET = "tabi-dev-share-unlock-fallback-secret";

function resolveUnlockSecret(secretOverride?: string): string {
  if (secretOverride && secretOverride.length > 0) {
    return secretOverride;
  }
  const envSecret = process.env.BETTER_AUTH_SECRET?.trim();
  if (envSecret && envSecret.length > 0) {
    return envSecret;
  }
  return DEFAULT_DEV_SECRET;
}

/**
 * Hashes a public-share access password using scrypt + random 16-byte salt.
 * Format: `scrypt:<saltHex>:<hashHex>`
 */
export function hashSharePassword(plainPassword: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto
    .scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH)
    .toString("hex");
  return `scrypt:${salt}:${derived}`;
}

/**
 * Verifies a plaintext password against a stored `scrypt:<saltHex>:<hashHex>` hash
 * using constant-time comparison.
 */
export function verifySharePassword(
  plainPassword: string,
  storedHash: string | null | undefined,
): boolean {
  if (!storedHash || typeof storedHash !== "string") {
    return false;
  }

  const parts = storedHash.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") {
    return false;
  }

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHex, "hex");
  if (expectedBuf.length !== SCRYPT_KEY_LENGTH) {
    return false;
  }

  const actualBuf = crypto.scryptSync(plainPassword, salt, SCRYPT_KEY_LENGTH);
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Signs an HttpOnly unlock cookie value using HMAC-SHA256 bound to both `shareId`
 * and `passwordHash`. Changing or removing `passwordHash` immediately invalidates
 * all previously issued unlock cookies.
 */
export function signShareUnlockCookie(
  shareId: string,
  passwordHash: string,
  secretOverride?: string,
): string {
  const secret = resolveUnlockSecret(secretOverride);
  return crypto
    .createHmac("sha256", secret)
    .update(`${shareId}:${passwordHash}`)
    .digest("hex");
}

/**
 * Verifies an unlock cookie value against `shareId` and current `passwordHash`
 * using constant-time comparison.
 */
export function verifyShareUnlockCookie(
  cookieValue: string | null | undefined,
  shareId: string,
  passwordHash: string | null | undefined,
  secretOverride?: string,
): boolean {
  if (!passwordHash || !cookieValue || typeof cookieValue !== "string") {
    return false;
  }

  const expected = signShareUnlockCookie(shareId, passwordHash, secretOverride);
  const actualBuf = Buffer.from(cookieValue.trim(), "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (actualBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Extracts a single named cookie value from an HTTP `Cookie` header string.
 */
export function extractCookieFromHeader(
  cookieHeader: string | null | undefined,
  name: string,
): string | null {
  if (!cookieHeader) {
    return null;
  }

  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIndex = part.indexOf("=");
    if (eqIndex <= 0) {
      continue;
    }
    const key = part.slice(0, eqIndex).trim();
    if (key === name) {
      const rawVal = part.slice(eqIndex + 1).trim();
      try {
        return decodeURIComponent(rawVal);
      } catch {
        return rawVal;
      }
    }
  }

  return null;
}
