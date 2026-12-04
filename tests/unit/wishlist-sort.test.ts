import { describe, expect, it } from "vitest";
import { sortWishlistItems } from "@/lib/wishlist-sort";

describe("sortWishlistItems", () => {
  const sample = [
    { id: "a", voteCount: 1, sortOrder: 0 },
    { id: "b", voteCount: 4, sortOrder: 1 },
    { id: "c", voteCount: 4, sortOrder: 2 },
    { id: "d", voteCount: 0, sortOrder: 3 },
  ];

  it("preserves sortOrder ascending in manual mode", () => {
    expect(sortWishlistItems(sample, "manual").map((i) => i.id)).toEqual([
      "a",
      "b",
      "c",
      "d",
    ]);
  });

  it("sorts by voteCount descending and breaks ties by sortOrder ascending in votes mode", () => {
    expect(sortWishlistItems(sample, "votes").map((i) => i.id)).toEqual([
      "b",
      "c",
      "a",
      "d",
    ]);
  });

  it("does not mutate the original input array", () => {
    const copy = [...sample];
    sortWishlistItems(copy, "votes");
    expect(copy.map((i) => i.id)).toEqual(["a", "b", "c", "d"]);
  });
});
