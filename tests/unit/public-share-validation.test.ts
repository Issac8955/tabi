import { describe, expect, it } from "vitest";
import {
  buildDefaultCloneTitle,
  cloneSharedTripSchema,
} from "@/lib/validations/share";

describe("public share & template clone Zod validation", () => {
  it("accepts valid startDate with optional title and normalizes blank title to undefined", () => {
    const withTitle = cloneSharedTripSchema.safeParse({
      startDate: "2026-10-01",
      title: "  我的關西賞楓行程  ",
    });
    expect(withTitle.success).toBe(true);
    if (withTitle.success) {
      expect(withTitle.data.startDate).toBe("2026-10-01");
      expect(withTitle.data.title).toBe("我的關西賞楓行程");
    }

    const blankTitle = cloneSharedTripSchema.safeParse({
      startDate: "2026-10-01",
      title: "   ",
    });
    expect(blankTitle.success).toBe(true);
    if (blankTitle.success) {
      expect(blankTitle.data.title).toBeUndefined();
    }
  });

  it("rejects invalid dates and oversized titles", () => {
    expect(
      cloneSharedTripSchema.safeParse({
        startDate: "2026-02-30",
      }).success,
    ).toBe(false);

    expect(
      cloneSharedTripSchema.safeParse({
        startDate: "not-a-date",
      }).success,
    ).toBe(false);

    expect(
      cloneSharedTripSchema.safeParse({
        startDate: "2026-10-01",
        title: "字".repeat(101),
      }).success,
    ).toBe(false);
  });

  it("builds default clone title while respecting 100-character trip title cap", () => {
    expect(buildDefaultCloneTitle("東京五日遊")).toBe("東京五日遊（複製）");

    const maxSource = "旅".repeat(100);
    const cloned = buildDefaultCloneTitle(maxSource);
    expect(cloned.length).toBeLessThanOrEqual(100);
    expect(cloned.endsWith("（複製）")).toBe(true);
  });
});
