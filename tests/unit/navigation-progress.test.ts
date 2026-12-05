import { describe, expect, it } from "vitest";
import {
  shouldStartNavigationProgress,
  type NavigationProgressDecisionInput,
} from "@/lib/navigation-progress";

function makeInput(
  overrides: Partial<NavigationProgressDecisionInput> = {},
): NavigationProgressDecisionInput {
  return {
    href: "/trips/trip_1/today",
    currentHref: "https://tabi.example.com/trips/trip_1",
    target: null,
    hasDownload: false,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...overrides,
  };
}

describe("shouldStartNavigationProgress", () => {
  it("returns true for same-origin left-click route changes", () => {
    expect(shouldStartNavigationProgress(makeInput())).toBe(true);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "/trips?filter=upcoming",
        }),
      ),
    ).toBe(true);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "/trips/trip_1?day=2",
          target: "_self",
        }),
      ),
    ).toBe(true);
  });

  it("returns false for identical path/query or same-page hash anchors", () => {
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "/trips/trip_1",
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "/trips/trip_1#day-2",
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "#day-2",
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "   ",
        }),
      ),
    ).toBe(false);
  });

  it("returns false for external origins, non-http schemes, and API/download links", () => {
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "https://maps.google.com/?q=Tokyo",
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "mailto:traveler@example.com",
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          href: "/api/trips/trip_1/export/ics",
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          hasDownload: true,
        }),
      ),
    ).toBe(false);
    expect(
      shouldStartNavigationProgress(
        makeInput({
          target: "_blank",
        }),
      ),
    ).toBe(false);
  });

  it("returns false for modifier keys, non-left clicks, and prevented events", () => {
    expect(shouldStartNavigationProgress(makeInput({ metaKey: true }))).toBe(
      false,
    );
    expect(shouldStartNavigationProgress(makeInput({ ctrlKey: true }))).toBe(
      false,
    );
    expect(shouldStartNavigationProgress(makeInput({ shiftKey: true }))).toBe(
      false,
    );
    expect(shouldStartNavigationProgress(makeInput({ altKey: true }))).toBe(
      false,
    );
    expect(shouldStartNavigationProgress(makeInput({ button: 1 }))).toBe(false);
    expect(shouldStartNavigationProgress(makeInput({ button: 2 }))).toBe(false);
    expect(
      shouldStartNavigationProgress(makeInput({ defaultPrevented: true })),
    ).toBe(false);
  });
});
