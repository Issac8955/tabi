import { addDaysToIsoDate, isValidIanaTimeZone } from "@/lib/date";
import { getZonedDateAndTime } from "@/lib/today-view";

export interface ReadinessPackingItemLike {
  scope: string;
  isTodo: boolean;
  isChecked: boolean;
  assigneeUserId: string | null;
  dueDate: string | null;
}

export interface TripReadinessSummary {
  totalTodos: number;
  completedTodos: number;
  remainingTodos: number;
  percentage: number;
  overdueCount: number;
  dueSoonCount: number;
  dueOrOverdueCount: number;
  assignedToMeTotalCount: number;
  assignedToMeIncompleteCount: number;
}

export type DueDateUrgency = "overdue" | "due_soon" | "normal";

export function getTodayIsoInTripTimezone(
  timezone: string,
  now: Date = new Date(),
): string {
  const safeTimezone = isValidIanaTimeZone(timezone) ? timezone.trim() : "UTC";
  try {
    return getZonedDateAndTime(safeTimezone, now).date;
  } catch {
    return getZonedDateAndTime("UTC", now).date;
  }
}

export function getDueDateUrgency(
  dueDate: string | null | undefined,
  isChecked: boolean,
  todayIso: string,
): DueDateUrgency | null {
  if (!dueDate || isChecked) {
    return null;
  }
  if (dueDate < todayIso) {
    return "overdue";
  }
  const dueSoonHorizon = addDaysToIsoDate(todayIso, 3);
  if (dueDate <= dueSoonHorizon) {
    return "due_soon";
  }
  return "normal";
}

/**
 * Pure departure-readiness calculator over shared pre-trip todo items (`isTodo === true`).
 */
export function computeTripReadiness(params: {
  items: ReadinessPackingItemLike[];
  currentUserId: string;
  todayIso: string;
}): TripReadinessSummary {
  const { items, currentUserId, todayIso } = params;
  const dueSoonHorizon = addDaysToIsoDate(todayIso, 3);

  const todoItems = items.filter(
    (item) => item.scope === "shared" && item.isTodo,
  );

  const totalTodos = todoItems.length;
  let completedTodos = 0;
  let overdueCount = 0;
  let dueSoonCount = 0;
  let assignedToMeTotalCount = 0;
  let assignedToMeIncompleteCount = 0;

  for (const item of todoItems) {
    if (item.isChecked) {
      completedTodos += 1;
    } else if (item.dueDate) {
      if (item.dueDate < todayIso) {
        overdueCount += 1;
      } else if (item.dueDate <= dueSoonHorizon) {
        dueSoonCount += 1;
      }
    }

    if (item.assigneeUserId === currentUserId) {
      assignedToMeTotalCount += 1;
      if (!item.isChecked) {
        assignedToMeIncompleteCount += 1;
      }
    }
  }

  const remainingTodos = Math.max(0, totalTodos - completedTodos);
  const percentage =
    totalTodos === 0 ? 0 : Math.round((completedTodos / totalTodos) * 100);

  return {
    totalTodos,
    completedTodos,
    remainingTodos,
    percentage,
    overdueCount,
    dueSoonCount,
    dueOrOverdueCount: overdueCount + dueSoonCount,
    assignedToMeTotalCount,
    assignedToMeIncompleteCount,
  };
}
