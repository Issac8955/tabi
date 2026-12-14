import { describe, expect, it } from "vitest";
import type { DaySnapshotItemData } from "@/db/schema";
import {
  extractMentionedUserIds,
  parseCommentTextSegments,
} from "@/lib/collab-comments";
import { computeDaySnapshotDiff } from "@/lib/day-snapshots";
import { computeTripReadiness, getDueDateUrgency } from "@/lib/trip-readiness";

describe("PR #4 pure collaboration & planning utilities", () => {
  it("parses @mentions safely from plain text without interpreting HTML", () => {
    const members = ["Alice", "Alice Chen", "小明"];
    const content =
      "請 @Alice Chen 與 @小明 確認 <script>alert(1)</script>，@NonMember 不算";

    const segments = parseCommentTextSegments(content, members);

    expect(segments).toEqual([
      { type: "text", value: "請 " },
      { type: "mention", value: "@Alice Chen" },
      { type: "text", value: " 與 " },
      { type: "mention", value: "@小明" },
      {
        type: "text",
        value: " 確認 <script>alert(1)</script>，@NonMember 不算",
      },
    ]);

    const ids = extractMentionedUserIds(content, [
      { userId: "u1", name: "Alice" },
      { userId: "u2", name: "Alice Chen" },
      { userId: "u3", name: "小明" },
    ]);
    expect(ids).toEqual(["u2", "u3"]);
  });

  it("computes trip departure readiness, overdue/due-soon counts, and assigned-to-me counts", () => {
    const empty = computeTripReadiness({
      items: [],
      currentUserId: "u1",
      todayIso: "2026-10-10",
    });
    expect(empty).toMatchObject({
      totalTodos: 0,
      completedTodos: 0,
      percentage: 0,
      dueOrOverdueCount: 0,
    });

    const summary = computeTripReadiness({
      items: [
        // Personal item ignored
        {
          scope: "personal",
          isTodo: false,
          isChecked: false,
          assigneeUserId: "u1",
          dueDate: "2026-10-01",
        },
        // Shared gear (not todo) ignored
        {
          scope: "shared",
          isTodo: false,
          isChecked: true,
          assigneeUserId: "u1",
          dueDate: null,
        },
        // Overdue todo assigned to u1
        {
          scope: "shared",
          isTodo: true,
          isChecked: false,
          assigneeUserId: "u1",
          dueDate: "2026-10-09",
        },
        // Due-soon todo assigned to u2 (within 3 days)
        {
          scope: "shared",
          isTodo: true,
          isChecked: false,
          assigneeUserId: "u2",
          dueDate: "2026-10-13",
        },
        // Future todo
        {
          scope: "shared",
          isTodo: true,
          isChecked: false,
          assigneeUserId: "u1",
          dueDate: "2026-10-20",
        },
        // Completed todo (even if date was earlier, should not count overdue)
        {
          scope: "shared",
          isTodo: true,
          isChecked: true,
          assigneeUserId: "u1",
          dueDate: "2026-10-01",
        },
      ],
      currentUserId: "u1",
      todayIso: "2026-10-10",
    });

    expect(summary).toEqual({
      totalTodos: 4,
      completedTodos: 1,
      remainingTodos: 3,
      percentage: 25,
      overdueCount: 1,
      dueSoonCount: 1,
      dueOrOverdueCount: 2,
      assignedToMeTotalCount: 3,
      assignedToMeIncompleteCount: 2,
    });

    expect(getDueDateUrgency("2026-10-09", false, "2026-10-10")).toBe(
      "overdue",
    );
    expect(getDueDateUrgency("2026-10-12", false, "2026-10-10")).toBe(
      "due_soon",
    );
    expect(getDueDateUrgency("2026-10-20", false, "2026-10-10")).toBe("normal");
    expect(getDueDateUrgency("2026-10-09", true, "2026-10-10")).toBeNull();
  });

  it("computes snapshot diff identifying Plan B moves, schedule restores, and deleted recreates", () => {
    const makeSnap = (
      id: string,
      title: string,
      sortOrder: number,
    ): DaySnapshotItemData => ({
      originalItemId: id,
      title,
      category: "attraction",
      bookingStatus: "unbooked",
      startTime: "09:00",
      endTime: "10:30",
      locationName: null,
      address: null,
      localName: null,
      localAddress: null,
      localPhone: null,
      mapUrl: null,
      lat: null,
      lng: null,
      transitMeta: null,
      sortOrder,
      isTimeLocked: false,
      notes: null,
    });

    const snapshotItems = [
      makeSnap("item_a", "伏見稻荷大社", 0),
      makeSnap("item_deleted", "已刪除的錦市場", 1),
    ];

    const currentDayMainItems = [
      {
        id: "item_a",
        title: "伏見稻荷大社",
        startTime: "11:00",
        endTime: "12:30",
        sortOrder: 0,
        isTimeLocked: false,
        tripDayId: "day_1",
        isPlanB: false,
      },
      {
        id: "item_new",
        title: "快照後新增景點",
        startTime: "15:00",
        endTime: "16:30",
        sortOrder: 1,
        isTimeLocked: false,
        tripDayId: "day_1",
        isPlanB: false,
      },
    ];

    const diff = computeDaySnapshotDiff({
      dayId: "day_1",
      currentDayMainItems,
      snapshotItems,
      existingTripItemsById: new Map(
        currentDayMainItems.map((item) => [item.id, item]),
      ),
    });

    expect(diff.itemsToMoveToPlanB).toEqual([
      { id: "item_new", title: "快照後新增景點", startTime: "15:00" },
    ]);
    expect(diff.itemsToRestore).toEqual([
      {
        originalItemId: "item_a",
        title: "伏見稻荷大社",
        startTime: "09:00",
        sortOrder: 0,
        willChangeSchedule: true,
      },
    ]);
    expect(diff.itemsToRecreate).toEqual([
      {
        originalItemId: "item_deleted",
        title: "已刪除的錦市場",
        startTime: "09:00",
      },
    ]);
  });
});
