import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET } from "@/app/api/health/route";
import { closeTestDb, ensureTestDbMigrated } from "../helpers/db";

describe("GET /api/health (integration)", () => {
  beforeAll(async () => {
    await ensureTestDbMigrated();
  });

  afterAll(async () => {
    await closeTestDb();
  });

  it("executes SELECT 1 against real PostgreSQL and returns 200", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = (await response.json()) as { ok: boolean; timestamp?: string };
    expect(body.ok).toBe(true);
    expect(typeof body.timestamp).toBe("string");
    expect(Number.isNaN(Date.parse(body.timestamp ?? ""))).toBe(false);
  });
});
