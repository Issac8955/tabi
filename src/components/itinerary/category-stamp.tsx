import { CATEGORY_META, type ItineraryCategory } from "@/lib/constants";

export function CategoryStamp({ category }: { category: ItineraryCategory }) {
  const meta = CATEGORY_META[category];
  return (
    <span
      style={{
        color: meta.cssVar,
        borderColor: meta.cssVar,
        backgroundColor: `color-mix(in srgb, ${meta.cssVar} 14%, transparent)`,
      }}
      className="inline-flex shrink-0 items-center rounded-sm border px-2 py-0.5 text-xs font-medium tracking-wide"
    >
      {meta.label}
    </span>
  );
}
