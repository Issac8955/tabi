import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { AppError } from "./errors";

const AES_ALGORITHM = "aes-256-gcm";
const CIPHER_VERSION = "v1";
const IV_BYTES = 12;
const AUTH_TAG_BYTES = 16;
const KEY_BYTES = 32;

const HEX_KEY_RE = /^[0-9a-fA-F]{64}$/;
const BASE64_KEY_RE = /^[A-Za-z0-9+/]{43}=$/;
const HEX_EVEN_OR_EMPTY_RE = /^(?:[0-9a-fA-F]{2})*$/;
const HEX_IV_RE = /^[0-9a-fA-F]{24}$/;
const HEX_TAG_RE = /^[0-9a-fA-F]{32}$/;

/**
 * Parses and validates the 32-byte AES-256-GCM key from `VAULT_ENCRYPTION_KEY`.
 * Strictly fail-closed: missing or malformed keys always throw AppError.
 */
export function parseVaultEncryptionKey(rawKey?: string): Buffer {
  const candidate = (rawKey ?? process.env.VAULT_ENCRYPTION_KEY ?? "").trim();
  if (!candidate) {
    throw new AppError(
      "INTERNAL_ERROR",
      "未設定 VAULT_ENCRYPTION_KEY，無法加解密個人常備匣資料",
    );
  }

  if (HEX_KEY_RE.test(candidate)) {
    const key = Buffer.from(candidate, "hex");
    if (key.length === KEY_BYTES) {
      return key;
    }
  }

  if (BASE64_KEY_RE.test(candidate)) {
    const key = Buffer.from(candidate, "base64");
    if (key.length === KEY_BYTES && key.toString("base64") === candidate) {
      return key;
    }
  }

  throw new AppError(
    "INTERNAL_ERROR",
    "VAULT_ENCRYPTION_KEY 格式無效，必須為 32 bytes（64 字元 hex 或 44 字元 Base64）",
  );
}

/**
 * Encrypts a plaintext vault secret using AES-256-GCM with a fresh 12-byte IV.
 * Output format: `v1:<ivHex>:<authTagHex>:<cipherHex>`.
 */
export function encryptVaultValue(plaintext: string, rawKey?: string): string {
  const key = parseVaultEncryptionKey(rawKey);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(AES_ALGORITHM, key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  if (authTag.length !== AUTH_TAG_BYTES) {
    throw new AppError("INTERNAL_ERROR", "個人常備匣加密標籤長度異常");
  }

  return `${CIPHER_VERSION}:${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts a `v1:<ivHex>:<authTagHex>:<cipherHex>` vault ciphertext.
 * Verifies version prefix, hex lengths, and GCM authentication tag (fail-closed).
 */
export function decryptVaultValue(payload: string, rawKey?: string): string {
  const key = parseVaultEncryptionKey(rawKey);
  const parts = payload.split(":");
  if (parts.length !== 4) {
    throw new AppError("INTERNAL_ERROR", "個人常備匣密文驗證失敗，無法解密");
  }

  const [version, ivHex, authTagHex, cipherHex] = parts;
  if (
    version !== CIPHER_VERSION ||
    !ivHex ||
    !authTagHex ||
    cipherHex === undefined ||
    !HEX_IV_RE.test(ivHex) ||
    !HEX_TAG_RE.test(authTagHex) ||
    !HEX_EVEN_OR_EMPTY_RE.test(cipherHex)
  ) {
    throw new AppError("INTERNAL_ERROR", "個人常備匣密文驗證失敗，無法解密");
  }

  try {
    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(authTagHex, "hex");
    const ciphertext = Buffer.from(cipherHex, "hex");

    const decipher = createDecipheriv(AES_ALGORITHM, key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]);
    return decrypted.toString("utf8");
  } catch {
    throw new AppError("INTERNAL_ERROR", "個人常備匣密文驗證失敗，無法解密");
  }
}

/**
 * Masks sensitive values for list/preview rendering, exposing at most the trailing 4 characters.
 */
export function maskVaultValue(plaintext: string): string {
  const trimmed = plaintext.trim();
  if (trimmed.length <= 4) {
    return "••••";
  }
  return `•••• •••• ${trimmed.slice(-4)}`;
}
