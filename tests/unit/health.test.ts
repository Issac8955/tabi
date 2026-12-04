import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/health/route";

describe("GET /api/health", () => {
  it("returns 200 with ok: true, timestamp, and no-store cache header", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = (await response.json()) as { ok: boolean; timestamp?: string };
    expect(body.ok).toBe(true);
    expect(typeof body.timestamp).toBe("string");
    expect(Number.isNaN(Date.parse(body.timestamp ?? ""))).toBe(false);
  });

  it("returns 503 with { ok: false } without internal error details when an error occurs", async () => {
    const dateSpy = vi
      .spyOn(Date.prototype, "toISOString")
      .mockImplementationOnce(() => {
        throw new Error("internal database connection leak");
      });

    const response = await GET();
    dateSpy.mockRestore();

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = await response.json();
    expect(body).toEqual({ ok: false });
  });
});
