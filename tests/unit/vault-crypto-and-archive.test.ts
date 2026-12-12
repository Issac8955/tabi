import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { groupAndFilterTrips } from "@/lib/trips-dashboard";
import { computeVaultExpiryStatus } from "@/lib/validations/vault";
import {
  decryptVaultValue,
  encryptVaultValue,
  maskVaultValue,
  parseVaultEncryptionKey,
} from "@/services/vault-crypto";

describe("Personal Traveler Vault AES-256-GCM crypto & utilities (unit)", () => {
  const originalKey = process.env.VAULT_ENCRYPTION_KEY;

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env.VAULT_ENCRYPTION_KEY;
    } else {
      process.env.VAULT_ENCRYPTION_KEY = originalKey;
    }
  });

  it("encrypts and decrypts cleanly with 64-hex and 44-base64 keys using unique 12-byte IVs", () => {
    const hexKey = randomBytes(32).toString("hex");
    const b64Key = randomBytes(32).toString("base64");

    const secret = "CX-8899-ASIA-MILES-1234";
    const cipher1 = encryptVaultValue(secret, hexKey);
    const cipher2 = encryptVaultValue(secret, hexKey);

    expect(cipher1).toMatch(/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
    expect(cipher2).toMatch(/^v1:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/);
    expect(cipher1).not.toBe(cipher2);
    expect(decryptVaultValue(cipher1, hexKey)).toBe(secret);
    expect(decryptVaultValue(cipher2, hexKey)).toBe(secret);

    const b64Cipher = encryptVaultValue("保單 POL-998877", b64Key);
    expect(decryptVaultValue(b64Cipher, b64Key)).toBe("保單 POL-998877");
  });

  it("fails closed when VAULT_ENCRYPTION_KEY is missing or wrong length", () => {
    delete process.env.VAULT_ENCRYPTION_KEY;
    expect(() => parseVaultEncryptionKey()).toThrow();
    expect(() => encryptVaultValue("secret")).toThrow();
    expect(() =>
      decryptVaultValue(`v1:${"aa".repeat(12)}:${"bb".repeat(16)}:cc`),
    ).toThrow();

    expect(() => parseVaultEncryptionKey("short-key")).toThrow();
    expect(() => parseVaultEncryptionKey("ab".repeat(16))).toThrow();
    expect(() =>
      parseVaultEncryptionKey(randomBytes(16).toString("base64")),
    ).toThrow();
  });

  it("rejects tampered ciphertext, authTag, IV, version prefix, or wrong key", () => {
    const keyA = randomBytes(32).toString("hex");
    const keyB = randomBytes(32).toString("hex");
    const encrypted = encryptVaultValue("SENSITIVE-9999", keyA);
    const [version, ivHex, tagHex, cipherHex] = encrypted.split(":");

    // Wrong key
    expect(() => decryptVaultValue(encrypted, keyB)).toThrow();

    // Tampered version
    expect(() =>
      decryptVaultValue(`v2:${ivHex}:${tagHex}:${cipherHex}`, keyA),
    ).toThrow();

    // Tampered ciphertext
    const flippedCipher =
      (cipherHex!.startsWith("00") ? "ff" : "00") + cipherHex!.slice(2);
    expect(() =>
      decryptVaultValue(`${version}:${ivHex}:${tagHex}:${flippedCipher}`, keyA),
    ).toThrow();

    // Tampered auth tag
    const flippedTag =
      (tagHex!.startsWith("00") ? "ff" : "00") + tagHex!.slice(2);
    expect(() =>
      decryptVaultValue(`${version}:${ivHex}:${flippedTag}:${cipherHex}`, keyA),
    ).toThrow();

    // Tampered IV
    const flippedIv =
      (ivHex!.startsWith("00") ? "ff" : "00") + ivHex!.slice(2);
    expect(() =>
      decryptVaultValue(`${version}:${flippedIv}:${tagHex}:${cipherHex}`, keyA),
    ).toThrow();
  });

  it("masks sensitive values and computes 180-day expiry warning status accurately", () => {
    expect(maskVaultValue("1234567890")).toBe("•••• •••• 7890");
    expect(maskVaultValue("1234")).toBe("••••");
    expect(maskVaultValue("abc")).toBe("••••");

    const now = new Date("2026-12-01T00:00:00.000Z");
    expect(computeVaultExpiryStatus(null, now)).toEqual({
      daysRemaining: null,
      isExpiringSoon: false,
      isExpired: false,
    });
    expect(computeVaultExpiryStatus("2027-03-01", now)).toEqual({
      daysRemaining: 90,
      isExpiringSoon: true,
      isExpired: false,
    });
    expect(computeVaultExpiryStatus("2027-05-30", now)).toEqual({
      daysRemaining: 180,
      isExpiringSoon: true,
      isExpired: false,
    });
    expect(computeVaultExpiryStatus("2027-05-31", now)).toEqual({
      daysRemaining: 181,
      isExpiringSoon: false,
      isExpired: false,
    });
    expect(computeVaultExpiryStatus("2026-11-20", now)).toEqual({
      daysRemaining: -11,
      isExpiringSoon: true,
      isExpired: true,
    });
  });

  it("forces archivedAt trips into the archived bucket regardless of dates", () => {
    const now = new Date("2026-12-10T04:00:00.000Z");
    const grouped = groupAndFilterTrips(
      [
        {
          id: "future_frozen",
          title: "未來但已歸檔",
          destination: "Tokyo",
          startDate: "2027-04-01",
          endDate: "2027-04-05",
          timezone: "Asia/Tokyo",
          archivedAt: new Date("2026-12-09T00:00:00.000Z"),
        },
        {
          id: "future_active",
          title: "未來進行規劃",
          destination: "Osaka",
          startDate: "2027-05-01",
          endDate: "2027-05-05",
          timezone: "Asia/Tokyo",
          archivedAt: null,
        },
      ],
      { now },
    );

    expect(grouped.upcoming.map((t) => t.id)).toEqual(["future_active"]);
    expect(grouped.archived.map((t) => t.id)).toEqual(["future_frozen"]);
  });
});
