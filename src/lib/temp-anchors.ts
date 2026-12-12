import type { StorageLike } from "@/lib/offline-cache";
import { isValidCoordinates } from "@/lib/maps";

export const TEMP_ANCHORS_STORAGE_PREFIX = "tabi-temp-anchors-";

export type TempAnchorKind = "parking" | "locker" | "meeting" | "other";

export interface TempPositionAnchor {
  id: string;
  tripId: string;
  kind: TempAnchorKind;
  label: string;
  lat: number | null;
  lng: number | null;
  createdAt: string;
}

export function getTempAnchorsStorageKey(userId: string): string {
  return `${TEMP_ANCHORS_STORAGE_PREFIX}${userId}`;
}

function resolveBrowserStorage(storage?: StorageLike | null): StorageLike | null {
  if (storage !== undefined) {
    return storage;
  }
  try {
    if (typeof window !== "undefined" && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function loadUserTempAnchors(
  userId: string,
  tripId?: string,
  storage?: StorageLike | null,
): TempPositionAnchor[] {
  const targetStorage = resolveBrowserStorage(storage);
  if (!targetStorage || !userId) {
    return [];
  }

  try {
    const raw = targetStorage.getItem(getTempAnchorsStorageKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    const valid: TempPositionAnchor[] = [];
    for (const entry of parsed) {
      if (!entry || typeof entry !== "object") continue;
      const item = entry as Record<string, unknown>;
      if (
        typeof item.id !== "string" ||
        typeof item.tripId !== "string" ||
        typeof item.label !== "string" ||
        !item.label.trim()
      ) {
        continue;
      }
      const kind: TempAnchorKind =
        item.kind === "parking" ||
        item.kind === "locker" ||
        item.kind === "meeting" ||
        item.kind === "other"
          ? item.kind
          : "other";
      const hasCoords = isValidCoordinates(
        typeof item.lat === "number" ? item.lat : null,
        typeof item.lng === "number" ? item.lng : null,
      );
      valid.push({
        id: item.id,
        tripId: item.tripId,
        kind,
        label: item.label.trim().slice(0, 140),
        lat: hasCoords ? (item.lat as number) : null,
        lng: hasCoords ? (item.lng as number) : null,
        createdAt:
          typeof item.createdAt === "string"
            ? item.createdAt
            : new Date().toISOString(),
      });
    }

    return tripId ? valid.filter((anchor) => anchor.tripId === tripId) : valid;
  } catch {
    return [];
  }
}

export function saveUserTempAnchor(
  userId: string,
  anchor: TempPositionAnchor,
  storage?: StorageLike | null,
): TempPositionAnchor[] {
  const targetStorage = resolveBrowserStorage(storage);
  if (!targetStorage || !userId) {
    return [];
  }

  const all = loadUserTempAnchors(userId, undefined, targetStorage);
  const next = [anchor, ...all.filter((a) => a.id !== anchor.id)].slice(0, 20);
  targetStorage.setItem(getTempAnchorsStorageKey(userId), JSON.stringify(next));
  return next.filter((a) => a.tripId === anchor.tripId);
}

export function removeUserTempAnchor(
  userId: string,
  anchorId: string,
  tripId?: string,
  storage?: StorageLike | null,
): TempPositionAnchor[] {
  const targetStorage = resolveBrowserStorage(storage);
  if (!targetStorage || !userId) {
    return [];
  }

  const all = loadUserTempAnchors(userId, undefined, targetStorage);
  const next = all.filter((a) => a.id !== anchorId);
  if (next.length === 0) {
    targetStorage.removeItem(getTempAnchorsStorageKey(userId));
  } else {
    targetStorage.setItem(
      getTempAnchorsStorageKey(userId),
      JSON.stringify(next),
    );
  }
  return tripId ? next.filter((a) => a.tripId === tripId) : next;
}

export function clearTempAnchorsFromStorage(
  storage?: StorageLike | null,
): void {
  const targetStorage = resolveBrowserStorage(storage);
  if (!targetStorage) return;

  const keysToDelete: string[] = [];
  for (let i = 0; i < targetStorage.length; i += 1) {
    const key = targetStorage.key(i);
    if (key && key.startsWith(TEMP_ANCHORS_STORAGE_PREFIX)) {
      keysToDelete.push(key);
    }
  }
  for (const key of keysToDelete) {
    targetStorage.removeItem(key);
  }
}
