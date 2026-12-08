"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, Save } from "lucide-react";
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

interface TripSettingsFormProps {
  tripId: string;
  initialValues: TripFormValues;
  canEdit: boolean;
  scheduledCountByDayNumber: Record<number, number>;
}

export function TripSettingsForm({
  tripId,
  initialValues,
  canEdit,
  scheduledCountByDayNumber,
}: TripSettingsFormProps) {
  const router = useRouter();
  const [values, setValues] = useState<TripFormValues>(initialValues);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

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

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
      });
      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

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

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {!canEdit ? (
        <div className="rounded-sm border border-border bg-secondary/60 px-3 py-2 text-xs text-muted-foreground">
          你目前為「檢視者」權限，僅可查閱旅程設定；如需調整日期或名稱，請聯繫旅程擁有者或編輯者。
        </div>
      ) : null}

      {errorMessage ? (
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
