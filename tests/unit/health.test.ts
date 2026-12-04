import { describe, expect, it, vi } from "vitest";

const executeMock = vi.fn();

vi.mock("@/db", () => ({
  db: {
    execute: executeMock,
  },
}));

describe("GET /api/health (unit)", () => {
  it("executes SELECT 1 and returns 200 with ok: true, timestamp, and no-store header", async () => {
    executeMock.mockResolvedValueOnce({ rows: [{ "?column?": 1 }] });

    const { GET } = await import("@/app/api/health/route");
    const response = await GET();

    expect(executeMock).toHaveBeenCalledTimes(1);
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = (await response.json()) as { ok: boolean; timestamp?: string };
    expect(body.ok).toBe(true);
    expect(typeof body.timestamp).toBe("string");
    expect(Number.isNaN(Date.parse(body.timestamp ?? ""))).toBe(false);
  });

  it("returns 503 with { ok: false } without internal error details when DB query fails", async () => {
    executeMock.mockRejectedValueOnce(
      new Error("password authentication failed for user secret_db_user"),
    );

    const { GET } = await import("@/app/api/health/route");
    const response = await GET();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = await response.json();
    expect(body).toEqual({ ok: false });
  });
});
