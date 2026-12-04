export type WishlistSortMode = "manual" | "votes";

export function sortWishlistItems<
  T extends { voteCount: number; sortOrder: number },
>(items: readonly T[], mode: WishlistSortMode): T[] {
  const copy = [...items];

  if (mode === "votes") {
    copy.sort((a, b) => {
      const voteDiff = b.voteCount - a.voteCount;
      if (voteDiff !== 0) {
        return voteDiff;
      }
      return a.sortOrder - b.sortOrder;
    });
    return copy;
  }

  copy.sort((a, b) => a.sortOrder - b.sortOrder);
  return copy;
}
