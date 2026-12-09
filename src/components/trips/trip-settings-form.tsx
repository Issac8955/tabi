"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, RefreshCw, Save } from "lucide-react";
import { toast } from "sonner";
import { updateTripAction } from "@/actions/trips";
import {
  buildTripCenterPayload,
  getComputedDayCount,
  TripFormFields,
  type TripFormValues,
} from "@/components/trips/trip-form-fields";
import { Button } from "@/components/ui/button";
import { calculateTripDayCount } from "@/lib/date";
import type { TripRecord } from "@/services/trips";

interface TripSettingsFormProps {
  tripId: string;
  initialVersion?: number;
  initialValues: TripFormValues;
  canEdit: boolean;
  scheduledCountByDayNumber: Record<number, number>;
}

function mapTripToFormValues(trip: TripRecord): TripFormValues {
  return {
    title: trip.title,
    destination: trip.destination,
    startDate: trip.startDate,
    endDate: trip.endDate,
    timezone: trip.timezone,
    baseCurrency: trip.baseCurrency,
    centerLat: trip.centerLat !== null ? String(trip.centerLat) : "",
    centerLng: trip.centerLng !== null ? String(trip.centerLng) : "",
  };
}

export function TripSettingsForm({
  tripId,
  initialVersion = 1,
  initialValues,
  canEdit,
  scheduledCountByDayNumber,
}: TripSettingsFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<TripFormValues>(initialValues);
  const [currentVersion, setCurrentVersion] = useState(initialVersion);
  const [conflictLatest, setConflictLatest] = useState<TripRecord | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    setCurrentVersion(initialVersion);
  }, [initialVersion]);

  const initialDayCount = calculateTripDayCount(
    initialValues.startDate,
    initialValues.endDate,
  );
  const nextDayCount = getComputedDayCount(values.startDate, values.endDate);
  const isShrinking =
    nextDayCount !== null && nextDayCount >= 1 && nextDayCount < initialDayCount;

  const affectedItemsCount = isShrinking
    ? Object.entries(scheduledCountByDayNumber).reduce(
        (sum, [dayStr, count]) =>
          Number(dayStr) > nextDayCount ? sum + count : sum,
        0,
      )
    : 0;

  async function submitUpdate(expectedVersionOverride?: number) {
    if (!canEdit) {
      return;
    }

    setErrorMessage(null);

    const centerCheck = buildTripCenterPayload(values);
    if (!centerCheck.ok) {
      setErrorMessage(centerCheck.message);
      toast.error(centerCheck.message);
      return;
    }

    setIsSubmitting(true);

    try {
      const result = await updateTripAction(tripId, {
        title: values.title,
        destination: values.destination,
        startDate: values.startDate,
        endDate: values.endDate,
        timezone: values.timezone,
        baseCurrency: values.baseCurrency,
        centerLat: centerCheck.centerLat,
        centerLng: centerCheck.centerLng,
        expectedTripVersion: expectedVersionOverride ?? currentVersion,
      });
      if (!result.ok) {
        if (
          result.code === "CONFLICT" &&
          result.details &&
          typeof result.details === "object" &&
          "latest" in result.details
        ) {
          const latest = (result.details as { latest: TripRecord }).latest;
          setConflictLatest(latest);
          setErrorMessage(result.message);
          toast.error(result.message);
          return;
        }
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      setConflictLatest(null);
      setCurrentVersion(result.data.trip.version);

      if (result.data.movedToWishlistCount > 0) {
        toast.success(
          `已更新旅程設定，並將 ${result.data.movedToWishlistCount} 個縮短天數的行程安全移至靈感清單`,
        );
      } else {
        toast.success("已儲存旅程設定");
      }

      router.refresh();
    } catch {
      const message = "更新旅程設定時發生異常，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitUpdate();
  }

  function handleLoadLatest() {
    if (!conflictLatest) return;
    setValues(mapTripToFormValues(conflictLatest));
    setCurrentVersion(conflictLatest.version);
    setConflictLatest(null);
    setErrorMessage(null);
    toast.success("已載入旅伴最新儲存的旅程設定");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!canEdit ? (
        <div className="rounded-sm border border-border bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          你目前為「檢視者」權限，僅可查閱旅程設定；如需調整日期或名稱，請聯繫旅程擁有者或編輯者。
        </div>
      ) : null}

      {conflictLatest ? (
        <div
          role="alert"
          data-testid="trip-conflict-banner"
          style={{
            borderColor: "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
            backgroundColor: "color-mix(in srgb, var(--stamp-attraction) 10%, transparent)",
          }}
          className="space-y-2.5 rounded-sm border p-3.5 text-xs"
        >
          <div className="flex items-start gap-2">
            <AlertTriangle
              className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--stamp-attraction)]"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <p className="font-semibold text-foreground">
                另一位旅伴剛更新了旅程設定（最新版：{conflictLatest.title}，{conflictLatest.startDate}～{conflictLatest.endDate}）
              </p>
              <p className="text-muted-foreground">
                你目前未儲存的修改已保留在表單中，請選擇要載入最新版或以你的修改覆蓋：
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={isSubmitting}
              onClick={handleLoadLatest}
              className="h-8 bg-surface text-xs"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>檢視並載入最新版</span>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={isSubmitting}
              onClick={() => void submitUpdate(conflictLatest.version)}
              className="h-8 text-xs"
            >
              <span>仍以我的修改覆蓋</span>
            </Button>
          </div>
        </div>
      ) : null}

      {errorMessage && !conflictLatest ? (
        <div
          role="alert"
          className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <TripFormFields
        idPrefix="settings-trip"
        values={values}
        disabled={!canEdit || isSubmitting}
        onChange={setValues}
      />

      {isShrinking ? (
        <div
          role="status"
          style={{
            borderColor: "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
            backgroundColor: "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
          }}
          className="flex items-start gap-2.5 rounded-sm border px-3 py-2.5 text-xs text-foreground"
        >
          <AlertTriangle
            className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--stamp-attraction)]"
            aria-hidden="true"
          />
          <div className="space-y-1">
            <p className="font-medium">
              旅程將由 {initialDayCount} 天縮短為 {nextDayCount} 天
            </p>
            <p className="text-muted-foreground">
              {affectedItemsCount > 0
                ? `Day ${nextDayCount + 1}–${initialDayCount} 內共有 ${affectedItemsCount} 個已排程項目，儲存後將安全退回「靈感清單」保留，不會被刪除。`
                : `系統將移除多餘天數；若該區間內有任何行程項目，會自動安全退回「靈感清單」保留。`}
            </p>
          </div>
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex justify-end pt-1">
          <Button type="submit" disabled={isSubmitting}>
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="h-4 w-4" aria-hidden="true" />
            )}
            <span>儲存旅程變更</span>
          </Button>
        </div>
      ) : null}
    </form>
  );
}
