import { describe, expect, it } from "vitest";
import {
  assertSafeTestDatabaseUrl,
  resolveDatabaseUrl,
  resolveSslConfig,
} from "@/db/config";

describe("database configuration helpers", () => {
  it("disables SSL for local CI postgres containers without sslmode", () => {
    expect(
      resolveSslConfig(
        "postgresql://tabi_test:tabi_test_password@localhost:5432/tabi_test",
      ),
    ).toBeUndefined();
    expect(
      resolveSslConfig(
        "postgresql://tabi_test:tabi_test_password@127.0.0.1:5432/tabi_test",
      ),
    ).toBeUndefined();
  });

  it("enables strict TLS for Neon or explicit sslmode=require", () => {
    expect(
      resolveSslConfig(
        "postgresql://user:pass@localhost:5432/tabi?sslmode=require",
      ),
    ).toEqual({ rejectUnauthorized: true });

    expect(
      resolveSslConfig(
        "postgresql://user:pass@ep-example-pooler.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      ),
    ).toEqual({ rejectUnauthorized: true });

    expect(
      resolveSslConfig(
        "postgresql://user:pass@ep-example.ap-southeast-1.aws.neon.tech/neondb",
      ),
    ).toEqual({ rejectUnauthorized: true });
  });

  it("requires TEST_DATABASE_URL during test mode and never falls back to DATABASE_URL", () => {
    expect(() =>
      resolveDatabaseUrl({
        NODE_ENV: "test",
        DATABASE_URL: "postgresql://user:pass@ep-dev.neon.tech/neondb",
      }),
    ).toThrow(/TEST_DATABASE_URL/);

    expect(
      resolveDatabaseUrl({
        NODE_ENV: "test",
        DATABASE_URL: "postgresql://user:pass@ep-dev.neon.tech/neondb",
        TEST_DATABASE_URL: "postgresql://user:pass@ep-test.neon.tech/neondb",
      }),
    ).toBe("postgresql://user:pass@ep-test.neon.tech/neondb");
  });

  it("rejects unsafe TEST_DATABASE_URL matching remote DATABASE_URL", () => {
    expect(() =>
      assertSafeTestDatabaseUrl({
        TEST_DATABASE_URL: "",
      }),
    ).toThrow(/TEST_DATABASE_URL/);

    expect(() =>
      assertSafeTestDatabaseUrl({
        DATABASE_URL:
          "postgresql://user:pass@ep-dev.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
        TEST_DATABASE_URL:
          "postgresql://user:pass@ep-dev.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      }),
    ).toThrow(/DATABASE_URL/);

    expect(() =>
      assertSafeTestDatabaseUrl({
        DATABASE_URL:
          "postgresql://user:pass@ep-dev.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
        TEST_DATABASE_URL:
          "postgresql://user:pass@ep-test.ap-southeast-1.aws.neon.tech/neondb?sslmode=require",
      }),
    ).not.toThrow();

    expect(() =>
      assertSafeTestDatabaseUrl({
        DATABASE_URL:
          "postgresql://tabi_test:tabi_test_password@localhost:5432/tabi_test",
        TEST_DATABASE_URL:
          "postgresql://tabi_test:tabi_test_password@localhost:5432/tabi_test",
      }),
    ).not.toThrow();
  });
});
